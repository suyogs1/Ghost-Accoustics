import { useFrameClock } from '../hooks/useFrameClock';
import { waveTelemetryLine } from '../wave/WaveRunner';
import type { WaveState } from '../wave/WaveRunner';
import { ZONES } from '../wave/zones';

interface Props {
  readonly wave: WaveState;
}

function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** The audience-side readout for the latest wave: timing math, a countdown, and the telemetry line. */
export function WaveTelemetry({ wave }: Props) {
  const armed = wave.phase === 'armed';
  const now = useFrameClock(armed);
  if (wave.phase === 'idle') return null;

  const remaining = Math.max(0, wave.triggerAt - now);
  const jitter = wave.firedAt === null ? null : wave.firedAt - wave.triggerAt;
  const zone = ZONES[wave.zoneIndex];
  const status =
    wave.phase === 'armed'
      ? `flashing in ${Math.round(remaining)} ms`
      : wave.phase === 'flashing'
        ? 'FLASHING now'
        : 'wave complete';

  return (
    <section className="card wave-card" aria-live="polite">
      <h2 className="card-title">Audience wave</h2>
      <p className="wave-line">{waveTelemetryLine(wave)}</p>
      <dl className="kv">
        <dt>Packet decoded (T0)</dt>
        <dd>{formatTime(wave.arrivedAt)}</dd>
        <dt>Trigger</dt>
        <dd>
          T0 + {wave.zoneIndex} x {wave.stepDelayMs} ms = T0 + {wave.offsetMs} ms ({zone?.label})
        </dd>
        <dt>Hold</dt>
        <dd>{wave.holdMs} ms</dd>
        <dt>Status</dt>
        <dd>{status}</dd>
        {jitter !== null && (
          <>
            <dt>Timer accuracy</dt>
            <dd>
              {jitter >= 0 ? '+' : ''}
              {jitter.toFixed(1)} ms vs plan
            </dd>
          </>
        )}
      </dl>
    </section>
  );
}
