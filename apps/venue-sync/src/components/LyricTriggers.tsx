import type { StageControls } from '../hooks/useStageLink';
import { LYRIC_TRIGGERS, SAMPLE_PACK } from '../lyrics/pack';

interface Props {
  readonly stage: StageControls;
  readonly compact?: boolean;
}

/** Stage buttons that broadcast LYRIC_SYNC: 3 bytes, 1.875 s of airtime each. */
export function LyricTriggers({ stage, compact = false }: Props) {
  const disabled = stage.busy || stage.tx.phase !== 'idle';
  const cursor = stage.lyricCursor;
  const cursorText = cursor
    ? `${SAMPLE_PACK.stanzas[cursor.stanzaIdx]?.name ?? '?'}, line ${cursor.lineIdx + 1}`
    : 'nothing cued yet';

  return (
    <div className="lyric-triggers">
      {!compact && (
        <p className="hint">
          {SAMPLE_PACK.title}. Phones hold the lyrics; each cue is just song, stanza and line, then they keep time on their own.
        </p>
      )}
      <div className={compact ? 'cues cues-compact' : 'cues'}>
        {LYRIC_TRIGGERS.map((t) => (
          <button
            key={t.id}
            type="button"
            className="btn cue"
            disabled={disabled}
            onClick={() => void stage.sendLyric(`Lyric cue: ${t.label}`, t.stanzaIdx, 0)}
          >
            <span className="cue-label">Trigger Lyric Cue: {t.label}</span>
          </button>
        ))}
        <button type="button" className="btn cue" disabled={disabled} onClick={() => void stage.sendNextLyricLine()}>
          <span className="cue-label">Next line</span>
          {!compact && <span className="cue-hint">last cue: {cursorText}</span>}
        </button>
      </div>
    </div>
  );
}
