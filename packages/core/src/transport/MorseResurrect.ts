/**
 * MorseResurrect: a 19th-century fallback for a 21st-century modem.
 *
 * Plain CW telegraphy over sound, for when the FSK modem is out of reach: a four-character
 * code (A-Z, 0-9) sent as 800 Hz beeps with standard timing. A beep is easier to hear through
 * noise than a data frame, but it carries almost nothing: "SOS" takes 1.6 s, "0X01" takes 4.5 s.
 *
 * Timing (international Morse, one unit = one dot):
 *   dot 60 ms, dash 180 ms (3 units), gap inside a letter 60 ms (1 unit), gap between letters 180 ms (3 units).
 */

export const MORSE_FREQUENCY_HZ = 800;
export const MORSE_DOT_MS = 60;
export const MORSE_DASH_MS = 180;
export const MORSE_ELEMENT_GAP_MS = 60;
export const MORSE_LETTER_GAP_MS = 180;
export const MORSE_MAX_CHARS = 4;

const TABLE: Readonly<Record<string, string>> = {
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  '0': '-----',
  '1': '.----',
  '2': '..---',
  '3': '...--',
  '4': '....-',
  '5': '.....',
  '6': '-....',
  '7': '--...',
  '8': '---..',
  '9': '----.',
};

const REVERSE: ReadonlyMap<string, string> = new Map(Object.entries(TABLE).map(([ch, code]) => [code, ch]));

/** Uppercases and checks a Morse payload: 1-4 characters, A-Z and 0-9 only. Throws RangeError otherwise. */
export function normalizeMorseText(text: string): string {
  const clean = text.trim().toUpperCase();
  if (!/^[A-Z0-9]+$/.test(clean) || clean.length > MORSE_MAX_CHARS) {
    throw new RangeError(`Morse beacon text must be 1-${MORSE_MAX_CHARS} characters, A-Z and 0-9 only (got "${text}")`);
  }
  return clean;
}

/** "SOS" -> "... --- ..." (dots and dashes, one space between letters). */
export function textToMorse(text: string): string {
  return [...normalizeMorseText(text)].map((ch) => TABLE[ch]!).join(' ');
}

/** "... --- ..." -> "SOS". Unknown patterns become "?". */
export function morseToText(morse: string): string {
  return morse
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((code) => REVERSE.get(code) ?? '?')
    .join('');
}

export interface MorseSegment {
  /** True while the carrier is on. */
  readonly tone: boolean;
  readonly startMs: number;
  readonly durationMs: number;
}

/** The on/off timeline for a message, starting at 0 ms with a tone and ending after the last tone. */
export function morseSchedule(text: string): readonly MorseSegment[] {
  const segments: MorseSegment[] = [];
  let t = 0;
  const push = (tone: boolean, durationMs: number): void => {
    segments.push({ tone, startMs: t, durationMs });
    t += durationMs;
  };
  const letters = [...normalizeMorseText(text)].map((ch) => TABLE[ch]!);
  letters.forEach((code, li) => {
    if (li > 0) push(false, MORSE_LETTER_GAP_MS);
    [...code].forEach((el, ei) => {
      if (ei > 0) push(false, MORSE_ELEMENT_GAP_MS);
      push(true, el === '.' ? MORSE_DOT_MS : MORSE_DASH_MS);
    });
  });
  return segments;
}

/** Total on-air time of a message in milliseconds. */
export function morseDurationMs(text: string): number {
  const segs = morseSchedule(text);
  const last = segs[segs.length - 1];
  return last ? last.startMs + last.durationMs : 0;
}

// ---- encoder: WebAudio ------------------------------------------------------

export interface PlayMorseOptions {
  /** Peak gain, 0..1. Default 0.3. */
  readonly level?: number;
  readonly frequencyHz?: number;
  /** Where to connect the tone. Defaults to the context's speakers. */
  readonly destination?: AudioNode;
}

/** Keying clicks come from switching a tone on and off abruptly; ramps this long remove them. */
const RAMP_S = 0.005;

/**
 * Plays a message as 800 Hz beeps on one OscillatorNode whose gain is keyed on and off.
 * Resolves when the last beep has ended.
 */
export function playMorse(ctx: BaseAudioContext, text: string, options: PlayMorseOptions = {}): Promise<void> {
  const segments = morseSchedule(text).filter((s) => s.tone);
  const level = Math.min(1, Math.max(0, options.level ?? 0.3));
  const t0 = ctx.currentTime + 0.05; // a little lead-in so the first beep is not clipped

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = options.frequencyHz ?? MORSE_FREQUENCY_HZ;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t0);

  for (const seg of segments) {
    const on = t0 + seg.startMs / 1000;
    const off = on + seg.durationMs / 1000;
    gain.gain.setValueAtTime(0, on);
    gain.gain.linearRampToValueAtTime(level, on + RAMP_S);
    gain.gain.setValueAtTime(level, off - RAMP_S);
    gain.gain.linearRampToValueAtTime(0, off);
  }

  osc.connect(gain).connect(options.destination ?? ctx.destination);
  const end = t0 + morseDurationMs(text) / 1000 + 0.02;
  return new Promise<void>((resolve) => {
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      resolve();
    };
    osc.start(t0);
    osc.stop(end);
  });
}

// ---- decoder: carrier bursts -> text ----------------------------------------

/** Tone shorter than this is a noise blip, not a dot. */
const MIN_TONE_MS = 30;
/** Tone at or above this is a dash (halfway between dot 60 and dash 180). */
const DASH_THRESHOLD_MS = 120;
/** Silence this long closes a letter (halfway between the 60 ms and 180 ms gaps, with margin for chunk size). */
const LETTER_GAP_MS = 120;
/** Silence this long ends the message. */
const MESSAGE_GAP_MS = 700;
/** A carrier that never stops is not Morse. */
const MAX_TONE_MS = 1000;
/** Fraction of a chunk's energy that must sit at the Morse frequency to call it a carrier. */
const MIN_TONE_FRACTION = 0.35;
/** Absolute floor, about -50 dBFS, so silence and hiss never count. */
const MIN_RMS = 0.003;
const MAX_LETTERS = 8;

export interface MorseDecoderOptions {
  readonly sampleRate: number;
  readonly onText: (text: string, morse: string) => void;
  readonly frequencyHz?: number;
}

/**
 * Turns carrier bursts into characters. Feed it consecutive audio chunks; time is counted in
 * samples, so timer jitter never matters. Each chunk is classified tone/no-tone with a Goertzel
 * filter tuned to the Morse frequency (a one-bin spectrum analyser), then burst and gap lengths
 * are matched against the 60/180 ms timing.
 */
export class MorseDecoder {
  private readonly coeff: number;
  private readonly sampleRate: number;
  private tone = false;
  private toneMs = 0;
  private silenceMs = 0;
  private pending = '';
  private letters: string[] = [];
  private morse: string[] = [];

  constructor(private readonly options: MorseDecoderOptions) {
    this.sampleRate = options.sampleRate;
    this.coeff = 2 * Math.cos((2 * Math.PI * (options.frequencyHz ?? MORSE_FREQUENCY_HZ)) / options.sampleRate);
  }

  /** Is the Morse carrier present in this chunk? Exposed so a UI can show a live key indicator. */
  detect(chunk: Float32Array): boolean {
    let s1 = 0;
    let s2 = 0;
    let sumSq = 0;
    for (let i = 0; i < chunk.length; i++) {
      const x = chunk[i]!;
      const s0 = x + this.coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
      sumSq += x * x;
    }
    const n = chunk.length;
    if (n === 0 || sumSq === 0) return false;
    const rms = Math.sqrt(sumSq / n);
    const power = s1 * s1 + s2 * s2 - this.coeff * s1 * s2;
    const fraction = (2 * power) / (n * sumSq);
    return rms > MIN_RMS && fraction > MIN_TONE_FRACTION;
  }

  /** Feed the next chunk of consecutive audio. */
  push(chunk: Float32Array): void {
    const ms = (chunk.length / this.sampleRate) * 1000;
    const on = this.detect(chunk);

    if (on) {
      if (!this.tone) {
        this.tone = true;
        this.toneMs = 0;
      }
      this.silenceMs = 0;
      this.toneMs += ms;
      if (this.toneMs > MAX_TONE_MS) this.reset(); // a steady tone, not telegraphy
      return;
    }

    if (this.tone) {
      this.tone = false;
      this.endTone();
      this.silenceMs = 0;
    }
    this.silenceMs += ms;
    if (this.pending !== '' && this.silenceMs >= LETTER_GAP_MS) this.closeLetter();
    if (this.letters.length > 0 && this.silenceMs >= MESSAGE_GAP_MS) this.emit();
  }

  /** Forget any half-heard message (call when input is muted). */
  reset(): void {
    this.tone = false;
    this.toneMs = 0;
    this.silenceMs = 0;
    this.pending = '';
    this.letters = [];
    this.morse = [];
  }

  private endTone(): void {
    if (this.toneMs < MIN_TONE_MS) return;
    this.pending += this.toneMs >= DASH_THRESHOLD_MS ? '-' : '.';
    if (this.pending.length > 6) this.pending = ''; // no character is longer than 5 elements
  }

  private closeLetter(): void {
    this.letters.push(REVERSE.get(this.pending) ?? '?');
    this.morse.push(this.pending);
    this.pending = '';
    if (this.letters.length >= MAX_LETTERS) this.emit();
  }

  private emit(): void {
    const text = this.letters.join('');
    const morse = this.morse.join(' ');
    this.letters = [];
    this.morse = [];
    this.options.onText(text, morse);
  }
}

/** Everything in one place, for callers that prefer a single import. */
export const MorseResurrect = {
  frequencyHz: MORSE_FREQUENCY_HZ,
  normalize: normalizeMorseText,
  encode: textToMorse,
  decode: morseToText,
  schedule: morseSchedule,
  durationMs: morseDurationMs,
  play: playMorse,
  createDecoder: (options: MorseDecoderOptions): MorseDecoder => new MorseDecoder(options),
} as const;
