import { useFrameClock } from '../hooks/useFrameClock';
import { useVirtualPhone } from '../hooks/useVirtualPhone';
import { paletteColor, readableTextOn } from '../venue/cues';
import { waveTelemetryLine } from '../wave/WaveRunner';
import type { WaveState } from '../wave/WaveRunner';
import { ZONES } from '../wave/zones';
import type { Zone } from '../wave/zones';

function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function Phone({ zone, enabled }: { readonly zone: Zone; readonly enabled: boolean }) {
  const wave: WaveState = useVirtualPhone(enabled, zone.index);
  const armed = wave.phase === 'armed';
  const now = useFrameClock(armed);
  const flashing = wave.phase === 'flashing';
  const remaining = Math.max(0, wave.triggerAt - now);

  const screen = flashing
    ? { background: paletteColor(wave.waveColor), color: readableTextOn(wave.waveColor) }
    : undefined;

  return (
    <figure className={`phone ${flashing ? 'is-flashing' : ''}`} aria-label={`Simulated phone, ${zone.label}`}>
      <div className="phone-screen" style={screen}>
        <span className="phone-notch" aria-hidden="true" />
        <figcaption className="phone-zone">{zone.label}</figcaption>
        {wave.phase === 'idle' && <p className="phone-state">waiting for a wave</p>}
        {armed && (
          <>
            <p className="phone-state">packet in at {formatTime(wave.arrivedAt)}</p>
            <p className="phone-big">{Math.round(remaining)} ms</p>
          </>
        )}
        {flashing && <p className="phone-big">FLASH</p>}
        {wave.phase === 'done' && <p className="phone-state">done</p>}
        {wave.phase !== 'idle' && <p className="phone-line">{waveTelemetryLine(wave)}</p>}
      </div>
    </figure>
  );
}

/** Three simulated phones on the in-memory bus: one packet lands on all, then they ripple by zone. */
export function VirtualPhones({ enabled }: { readonly enabled: boolean }) {
  return (
    <div className="phones">
      {ZONES.map((z) => (
        <Phone key={z.index} zone={z} enabled={enabled} />
      ))}
    </div>
  );
}
