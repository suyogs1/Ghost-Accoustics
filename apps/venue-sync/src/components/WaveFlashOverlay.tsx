import { paletteColor, readableTextOn } from '../venue/cues';
import { waveTelemetryLine } from '../wave/WaveRunner';
import type { WaveState } from '../wave/WaveRunner';

interface Props {
  readonly wave: WaveState;
}

/** Full-screen flash in the wave color for the hold time, with the telemetry line on top. */
export function WaveFlashOverlay({ wave }: Props) {
  if (wave.phase !== 'flashing') return null;
  return (
    <div
      className="wave-flash"
      role="status"
      aria-live="assertive"
      style={{ background: paletteColor(wave.waveColor), color: readableTextOn(wave.waveColor) }}
    >
      <p className="wave-flash-line">{waveTelemetryLine(wave)}</p>
    </div>
  );
}
