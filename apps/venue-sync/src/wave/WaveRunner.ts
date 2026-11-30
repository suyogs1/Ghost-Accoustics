import type { WaveCue } from '@ghost-acoustics/schema-compiler/generated/types';

export type WavePhase = 'idle' | 'armed' | 'flashing' | 'done';

export interface WaveState {
  readonly phase: WavePhase;
  readonly cueId: number;
  readonly waveColor: number;
  readonly stepDelayMs: number;
  readonly holdMs: number;
  readonly zoneIndex: number;
  /** zoneIndex * stepDelayMs */
  readonly offsetMs: number;
  /** Decode arrival, wall clock (for display). */
  readonly arrivedAt: number;
  /** T0: decode arrival on the monotonic clock. */
  readonly t0: number;
  /** T0 + offset: when the flash is meant to start (monotonic). */
  readonly triggerAt: number;
  /** When the flash really started (monotonic), or null before it fires. */
  readonly firedAt: number | null;
  readonly crc: string;
}

export const IDLE_WAVE: WaveState = {
  phase: 'idle',
  cueId: 0,
  waveColor: 0,
  stepDelayMs: 0,
  holdMs: 0,
  zoneIndex: 0,
  offsetMs: 0,
  arrivedAt: 0,
  t0: 0,
  triggerAt: 0,
  firedAt: null,
  crc: '',
};

/** How a phone's flash timing is worked out: triggerTime = T0 + zoneIndex * stepDelayMs. */
export function waveOffsetMs(zoneIndex: number, stepDelayMs: number): number {
  return zoneIndex * stepDelayMs;
}

/** The telemetry line shown on every phone. */
export function waveTelemetryLine(state: WaveState): string {
  return `Wave #${state.cueId} | Zone ${state.zoneIndex + 1} | Offset: +${state.offsetMs}ms | CRC MATCH`;
}

/**
 * Schedules one phone's part of a wave. A newer wave replaces any pending one, so a
 * late or repeated cue can never leave a stale flash behind.
 */
export class WaveRunner {
  private fireTimer: ReturnType<typeof setTimeout> | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private state: WaveState = IDLE_WAVE;

  constructor(private readonly onChange: (state: WaveState) => void) {}

  /**
   * Call the moment the packet decodes. `t0` is taken here, so every phone measures its own
   * offset from its own decode time and no clock sync is needed between phones.
   */
  arm(wave: WaveCue, zoneIndex: number, rx: { arrivedAt: number; crc: string }): void {
    this.cancel();
    const t0 = performance.now();
    const offsetMs = waveOffsetMs(zoneIndex, wave.stepDelayMs);
    this.set({
      phase: 'armed',
      cueId: wave.cueId,
      waveColor: wave.waveColor,
      stepDelayMs: wave.stepDelayMs,
      holdMs: wave.holdMs,
      zoneIndex,
      offsetMs,
      arrivedAt: rx.arrivedAt,
      t0,
      triggerAt: t0 + offsetMs,
      firedAt: null,
      crc: rx.crc,
    });

    this.fireTimer = setTimeout(() => {
      this.set({ ...this.state, phase: 'flashing', firedAt: performance.now() });
      this.holdTimer = setTimeout(() => this.set({ ...this.state, phase: 'done' }), wave.holdMs);
    }, offsetMs);
  }

  cancel(): void {
    if (this.fireTimer) clearTimeout(this.fireTimer);
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.fireTimer = null;
    this.holdTimer = null;
  }

  reset(): void {
    this.cancel();
    this.set(IDLE_WAVE);
  }

  private set(next: WaveState): void {
    this.state = next;
    this.onChange(next);
  }
}
