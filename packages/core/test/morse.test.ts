import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fc from 'fast-check';
import {
  MORSE_FREQUENCY_HZ,
  MorseDecoder,
  morseDurationMs,
  morseSchedule,
  morseToText,
  normalizeMorseText,
  textToMorse,
} from '../src/index';
import { runProperty } from '../test-utils/pbt';

const SUITE = 'core';
const SAMPLE_RATE = 48_000;
const CHUNK = 1024; // same chunk size as the live capture worklet

/** Deterministic PRNG (mulberry32). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Renders a message the way playMorse does, with lead-in silence, a tail and background noise. */
function render(text: string, noise: number, rand: () => number, frequencyHz = MORSE_FREQUENCY_HZ): Float32Array {
  const leadMs = 300;
  const tailMs = 1000;
  const total = Math.ceil(((leadMs + morseDurationMs(text) + tailMs) / 1000) * SAMPLE_RATE);
  const out = new Float32Array(total);
  for (const seg of morseSchedule(text)) {
    if (!seg.tone) continue;
    const from = Math.floor(((leadMs + seg.startMs) / 1000) * SAMPLE_RATE);
    const to = Math.floor(((leadMs + seg.startMs + seg.durationMs) / 1000) * SAMPLE_RATE);
    for (let i = from; i < to; i++) out[i] = 0.3 * Math.sin((2 * Math.PI * frequencyHz * i) / SAMPLE_RATE);
  }
  for (let i = 0; i < total; i++) out[i]! += noise * (rand() * 2 - 1);
  return out;
}

function decodeAll(samples: Float32Array): string[] {
  const heard: string[] = [];
  const decoder = new MorseDecoder({ sampleRate: SAMPLE_RATE, onText: (t) => heard.push(t) });
  for (let i = 0; i + CHUNK <= samples.length; i += CHUNK) decoder.push(samples.subarray(i, i + CHUNK));
  return heard;
}

const textArb = fc.stringMatching(/^[A-Z0-9]{1,4}$/);

test('Morse: table round-trips and timing matches the standard', () => {
  assert.equal(textToMorse('SOS'), '... --- ...');
  assert.equal(morseToText('... --- ...'), 'SOS');
  assert.equal(normalizeMorseText(' gho '), 'GHO');
  assert.throws(() => normalizeMorseText('0x01!'), RangeError);
  assert.throws(() => normalizeMorseText('GHOST'), RangeError);
  // SOS: 3 dots + 3 dashes + 3 dots, 6 intra-letter gaps, 2 letter gaps.
  assert.equal(morseDurationMs('SOS'), 6 * 60 + 3 * 180 + 6 * 60 + 2 * 180);
});

test('PBT: every 1-4 character code survives decode from rendered 800 Hz audio with room noise', async () => {
  await runProperty(
    SUITE,
    'Morse audio round-trip',
    fc.property(textArb, fc.integer({ min: 0, max: 0xffffffff }), (text, seed) => {
      const heard = decodeAll(render(text, 0.05, prng(seed)));
      assert.deepEqual(heard, [text]);
      assert.equal(morseToText(textToMorse(text)), text);
    }),
    { numRuns: 200 },
  );
});

test('Morse decoder ignores noise and off-frequency tones', () => {
  const rand = prng(7);
  assert.deepEqual(decodeAll(render('SOS', 0.15, rand, 2400)), []);
  const silence = new Float32Array(SAMPLE_RATE * 3);
  for (let i = 0; i < silence.length; i++) silence[i] = 0.1 * (rand() * 2 - 1);
  assert.deepEqual(decodeAll(silence), []);
});
