import { SAMPLE_PACK, findLine, flattenPack } from './pack';
import type { FlatLine, LyricPack } from './pack';

export interface LyricCue {
  readonly songId: number;
  readonly stanzaIdx: number;
  readonly lineIdx: number;
}

/** What the last LYRIC_SYNC packet said, and how far this phone's own clock had drifted from it. */
export interface SyncInfo {
  readonly songId: number;
  readonly stanzaIdx: number;
  readonly lineIdx: number;
  /** 1-based line number in the song, or 0 if the cue pointed outside the pack. */
  readonly lineNumber: number;
  /**
   * The phone's free-running lyric clock minus the cue's position on the song timeline, in ms,
   * at the instant the packet decoded. Positive = this phone was ahead of the stage.
   */
  readonly clockDeltaMs: number;
  /** The first cue has nothing to compare against, so its delta is 0 by definition. */
  readonly firstSync: boolean;
  readonly arrivedAt: number;
}

export interface LyricState {
  readonly phase: 'idle' | 'live' | 'unknown';
  readonly pack: LyricPack;
  /** The line currently lit. It moves on its own between cues. */
  readonly active: FlatLine | null;
  readonly synced: SyncInfo | null;
  /** Counts every accepted cue, so the UI can replay animations for a repeated cue. */
  readonly syncCount: number;
}

export function idleLyricState(pack: LyricPack = SAMPLE_PACK): LyricState {
  return { phase: 'idle', pack, active: null, synced: null, syncCount: 0 };
}

/**
 * Keeps one phone's lyric position. Between cues the phone advances line by line on its own
 * (using each line's duration), and every cue re-anchors it. `clockRate` lets the loopback
 * simulation give virtual listeners a deliberately drifting clock.
 */
export class LyricEngine {
  private readonly lines: readonly FlatLine[];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private anchorPos = 0;
  private anchorPerf = 0;
  private hasAnchor = false;
  private state: LyricState;

  constructor(
    private readonly onChange: (state: LyricState) => void,
    private readonly clockRate = 1,
    private readonly pack: LyricPack = SAMPLE_PACK,
  ) {
    this.lines = flattenPack(pack);
    this.state = idleLyricState(pack);
  }

  /** Call when a LYRIC_SYNC packet decodes. */
  sync(cue: LyricCue, arrivedAt: number): void {
    this.clearTimer();
    const nowPerf = performance.now();
    const line = cue.songId === this.pack.songId ? findLine(this.lines, cue.stanzaIdx, cue.lineIdx) : undefined;

    if (!line) {
      this.set({
        phase: 'unknown',
        pack: this.pack,
        active: null,
        synced: {
          ...cue,
          lineNumber: 0,
          clockDeltaMs: 0,
          firstSync: false,
          arrivedAt,
        },
        syncCount: this.state.syncCount + 1,
      });
      return;
    }

    const firstSync = !this.hasAnchor;
    const predicted = firstSync ? line.startMs : this.anchorPos + (nowPerf - this.anchorPerf) * this.clockRate;
    const clockDeltaMs = Math.round(predicted - line.startMs);
    this.anchorPos = line.startMs;
    this.anchorPerf = nowPerf;
    this.hasAnchor = true;

    this.set({
      phase: 'live',
      pack: this.pack,
      active: line,
      synced: { ...cue, lineNumber: line.lineNumber, clockDeltaMs, firstSync, arrivedAt },
      syncCount: this.state.syncCount + 1,
    });
    this.scheduleAdvance(line);
  }

  reset(): void {
    this.clearTimer();
    this.hasAnchor = false;
    this.set(idleLyricState(this.pack));
  }

  private scheduleAdvance(line: FlatLine): void {
    const next = this.lines[line.lineNumber]; // lineNumber is 1-based, so this is the following line
    if (!next) return;
    this.timer = setTimeout(() => {
      this.set({ ...this.state, active: next });
      this.scheduleAdvance(next);
    }, line.durationMs / this.clockRate);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private set(next: LyricState): void {
    this.state = next;
    this.onChange(next);
  }
}
