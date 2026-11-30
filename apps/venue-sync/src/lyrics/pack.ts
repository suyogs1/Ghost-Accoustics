/**
 * A lyric pack ships inside the app, so only three bytes (song, stanza, line) cross the air.
 * Line durations let a phone keep time on its own between cues: at 1.9 s of airtime per cue
 * it is far cheaper to sync once per stanza than once per line.
 */
export interface LyricLine {
  readonly text: string;
  readonly durationMs: number;
}

export interface LyricStanza {
  readonly name: string;
  readonly lines: readonly LyricLine[];
}

export interface LyricPack {
  readonly songId: number;
  readonly title: string;
  readonly stanzas: readonly LyricStanza[];
}

export const SAMPLE_PACK: LyricPack = {
  songId: 1,
  title: 'Ghost Signal (demo track)',
  stanzas: [
    {
      name: 'Verse 1',
      lines: [
        { text: 'Quiet room, a hidden hum', durationMs: 3200 },
        { text: 'Every phone begins to listen', durationMs: 3600 },
        { text: 'No wires pulled, no network came', durationMs: 3600 },
        { text: 'Just a whisper in the air', durationMs: 3200 },
      ],
    },
    {
      name: 'Chorus',
      lines: [
        { text: 'Sing it out, the sky is wired', durationMs: 3400 },
        { text: 'Sound becomes the thread', durationMs: 3000 },
        { text: 'Every voice a little light', durationMs: 3400 },
        { text: 'We are all in sync', durationMs: 3000 },
      ],
    },
    {
      name: 'Bridge',
      lines: [
        { text: 'Hold the note, let silence breathe', durationMs: 3800 },
        { text: 'One small chirp, a thousand answers', durationMs: 3800 },
        { text: 'Low and slow, then rising higher', durationMs: 3600 },
        { text: 'Wave it through the crowd', durationMs: 3200 },
      ],
    },
    {
      name: 'Outro',
      lines: [
        { text: 'Lights go down, the signal stays', durationMs: 3600 },
        { text: 'Echoes fade to gold', durationMs: 3000 },
        { text: 'Thanks for listening', durationMs: 3000 },
        { text: 'Goodnight, ghost', durationMs: 3600 },
      ],
    },
  ],
};

export interface FlatLine {
  readonly stanzaIdx: number;
  readonly lineIdx: number;
  /** 1-based position in the whole song. */
  readonly lineNumber: number;
  readonly text: string;
  /** Position on the song timeline where this line starts. */
  readonly startMs: number;
  readonly durationMs: number;
}

/** The song as one timeline of lines. */
export function flattenPack(pack: LyricPack): readonly FlatLine[] {
  const out: FlatLine[] = [];
  let startMs = 0;
  pack.stanzas.forEach((stanza, stanzaIdx) => {
    stanza.lines.forEach((line, lineIdx) => {
      out.push({
        stanzaIdx,
        lineIdx,
        lineNumber: out.length + 1,
        text: line.text,
        startMs,
        durationMs: line.durationMs,
      });
      startMs += line.durationMs;
    });
  });
  return out;
}

export function findLine(lines: readonly FlatLine[], stanzaIdx: number, lineIdx: number): FlatLine | undefined {
  return lines.find((l) => l.stanzaIdx === stanzaIdx && l.lineIdx === lineIdx);
}

/** Stage quick-triggers: a stanza's first line. */
export const LYRIC_TRIGGERS = [
  { id: 'verse-1', label: 'Verse 1', stanzaIdx: 0 },
  { id: 'chorus', label: 'Chorus', stanzaIdx: 1 },
  { id: 'bridge', label: 'Bridge', stanzaIdx: 2 },
] as const;
