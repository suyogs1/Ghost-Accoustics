import { useFrameClock } from '../hooks/useFrameClock';
import type { StageControls } from '../hooks/useStageLink';
import { paletteColor, readableTextOn } from '../venue/cues';
import { ZONES } from '../wave/zones';

interface Props {
  readonly stage: StageControls;
}

/**
 * Left -> Center -> Right preview of what the room will do. It starts when the packet finishes
 * playing, which is the moment real phones decode it and start their own timers.
 */
export function ZoneWavePreview({ stage }: Props) {
  const run = stage.waveRun;
  const total = run ? 2 * run.stepDelayMs + run.holdMs : 0;
  const now = useFrameClock(run !== null);
  const elapsed = run ? Math.max(0, now - run.startedAt) : 0;
  const running = run !== null && elapsed <= total + 250;

  // The bright "head" glides from the Left zone centre to the Right zone centre.
  const travelMs = run ? Math.max(1, 2 * run.stepDelayMs) : 1;
  const head = run ? Math.min(1, elapsed / travelMs) : 0;

  const status = stage.wavePending
    ? 'Packet on air: the wave starts when it ends'
    : run === null
      ? 'Ready: press Trigger Audience Wave'
      : running
        ? `Wave #${run.cueId} rippling`
        : `Wave #${run.cueId} complete`;

  return (
    <div className="zone-preview">
      <div className="zone-track" aria-hidden="true">
        {ZONES.map((z) => {
          const start = run ? z.index * run.stepDelayMs : 0;
          const lit = run !== null && elapsed >= start && elapsed < start + run.holdMs;
          const done = run !== null && elapsed >= start + run.holdMs;
          return (
            <div
              key={z.index}
              className={`zone-block ${lit ? 'is-lit' : ''} ${done ? 'is-done' : ''}`}
              style={lit && run ? { background: paletteColor(run.waveColor), color: readableTextOn(run.waveColor) } : undefined}
            >
              <span className="zone-name">{z.label}</span>
              <span className="zone-offset">{run ? `+${start} ms` : `+${z.index} x step`}</span>
            </div>
          );
        })}
        {run !== null && running && (
          <span
            className="zone-head"
            style={{ left: `${(1 / 6 + head * (4 / 6)) * 100}%`, background: paletteColor(run.waveColor) }}
          />
        )}
      </div>
      <p className="zone-status" role="status">
        {status}
      </p>
    </div>
  );
}
