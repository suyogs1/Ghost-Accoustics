import type { TransmitLayer, TransmitLayerHandle } from '@ghost-acoustics/core';

/**
 * "The Phantom Toll": a distant church bell under every Haunted Mask cue.
 *
 * A bell is a handful of inharmonic partials that ring and decay (hum, prime, minor third,
 * fifth, nominal and two upper partials), synthesised here with sine oscillators. Fundamental
 * 185 Hz, so the highest partial is about 490 Hz: well under the 1.9 kHz data band and inside
 * the same low region as the wind mask. It tolls once at the start and then every 1.6 s for as
 * long as the cue is on the air, and never outlasts the half-duplex drain.
 */
const FUNDAMENTAL_HZ = 185;
/** [ratio to fundamental, relative level, decay time constant in seconds] */
const PARTIALS: readonly (readonly [number, number, number])[] = [
  [0.5, 0.5, 2.6], // hum
  [1.0, 1.0, 1.9], // prime
  [1.183, 0.55, 1.4], // minor third: the "spooky" colour of a real bell
  [1.506, 0.35, 1.1], // fifth
  [2.0, 0.45, 0.9], // nominal
  [2.514, 0.25, 0.6],
  [2.662, 0.2, 0.5],
];
const TOLL_INTERVAL_S = 1.6;
/** Kept quiet: atmosphere, not a second signal. */
const BASE_LEVEL = 0.06;

export const phantomTollLayer: TransmitLayer = (ctx, info): TransmitLayerHandle | null => {
  if (info.profile !== 'haunted-atmosphere') return null;

  const master = ctx.createGain();
  master.gain.value = BASE_LEVEL * (0.5 + info.volume / 100);
  // A gentle low-pass makes it sound far away and keeps every overtone out of the data band.
  const distance = ctx.createBiquadFilter();
  distance.type = 'lowpass';
  distance.frequency.value = 900;
  distance.Q.value = 0.5;
  distance.connect(master).connect(ctx.destination);

  const oscillators: OscillatorNode[] = [];
  const gains: GainNode[] = [];
  const t0 = ctx.currentTime;
  const tolls = Math.max(1, Math.floor(info.durationSeconds / TOLL_INTERVAL_S));

  for (let k = 0; k < tolls; k++) {
    const strike = t0 + k * TOLL_INTERVAL_S;
    for (const [ratio, level, decay] of PARTIALS) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      // Slight random detune per strike, so repeated tolls do not sound mechanical.
      osc.frequency.value = FUNDAMENTAL_HZ * ratio * (1 + (Math.random() - 0.5) * 0.004);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, strike);
      g.gain.linearRampToValueAtTime(level, strike + 0.008);
      g.gain.setTargetAtTime(0, strike + 0.008, decay / 3);
      osc.connect(g).connect(distance);
      osc.start(strike);
      osc.stop(strike + decay * 2.5);
      oscillators.push(osc);
      gains.push(g);
    }
  }

  let done = false;
  const dispose = (): void => {
    if (done) return;
    done = true;
    for (const osc of oscillators) {
      try {
        osc.stop();
      } catch {
        // already stopped
      }
      osc.disconnect();
    }
    for (const g of gains) g.disconnect();
    distance.disconnect();
    master.disconnect();
  };

  return {
    fadeOut(durationMs: number): void {
      if (done) return;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + Math.max(0.05, durationMs / 1000));
      setTimeout(dispose, durationMs + 60);
    },
  };
};
