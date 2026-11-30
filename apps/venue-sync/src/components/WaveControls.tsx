import { useState } from 'react';
import type { StageControls, WaveSettings } from '../hooks/useStageLink';
import { paletteColor, readableTextOn } from '../venue/cues';

export const DEFAULT_WAVE: WaveSettings = { waveColor: 128, stepDelayMs: 400, holdMs: 600 };
const STEP_PRESETS = [300, 400, 500] as const;
const HOLD_PRESETS = [400, 600, 900] as const;
const WAVE_COLORS = [
  { index: 128, name: 'cyan' },
  { index: 43, name: 'gold' },
  { index: 213, name: 'magenta' },
  { index: 85, name: 'green' },
] as const;
const MAX_MS = 5000;

interface Props {
  readonly stage: StageControls;
  /** Just the trigger button with default timing (used on the audience screen in loopback). */
  readonly compact?: boolean;
}

export function WaveControls({ stage, compact = false }: Props) {
  const [settings, setSettings] = useState<WaveSettings>(DEFAULT_WAVE);
  const disabled = stage.busy || stage.tx.phase !== 'idle';
  const trigger = (): void => void stage.sendWave(compact ? DEFAULT_WAVE : settings);

  if (compact) {
    return (
      <button type="button" className="btn btn-wave" disabled={disabled} onClick={trigger}>
        Trigger Audience Wave (Choreography)
      </button>
    );
  }

  const patch = (changes: Partial<WaveSettings>): void => setSettings((s) => ({ ...s, ...changes }));
  const spanMs = 2 * settings.stepDelayMs + settings.holdMs;

  return (
    <div className="wave-controls">
      <button type="button" className="btn btn-wave" disabled={disabled} onClick={trigger}>
        Trigger Audience Wave (Choreography)
      </button>

      <fieldset className="chips">
        <legend>Step delay per zone</legend>
        {STEP_PRESETS.map((ms) => (
          <button
            key={ms}
            type="button"
            className="chip-btn"
            aria-pressed={settings.stepDelayMs === ms}
            onClick={() => patch({ stepDelayMs: ms })}
          >
            {ms} ms
          </button>
        ))}
        <label className="chip-input">
          <span className="sr-only">Custom step delay in milliseconds</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_MS}
            step={50}
            value={settings.stepDelayMs}
            onChange={(e) => patch({ stepDelayMs: Math.min(MAX_MS, Math.max(0, Math.round(Number(e.target.value) || 0))) })}
          />
          <span aria-hidden="true">ms</span>
        </label>
      </fieldset>

      <fieldset className="chips">
        <legend>Hold per phone</legend>
        {HOLD_PRESETS.map((ms) => (
          <button
            key={ms}
            type="button"
            className="chip-btn"
            aria-pressed={settings.holdMs === ms}
            onClick={() => patch({ holdMs: ms })}
          >
            {ms} ms
          </button>
        ))}
      </fieldset>

      <fieldset className="chips">
        <legend>Wave color</legend>
        {WAVE_COLORS.map((c) => (
          <button
            key={c.index}
            type="button"
            className="chip-btn chip-swatch"
            aria-pressed={settings.waveColor === c.index}
            aria-label={`${c.name}, palette ${c.index}`}
            style={{ background: paletteColor(c.index), color: readableTextOn(c.index) }}
            onClick={() => patch({ waveColor: c.index })}
          >
            {c.index}
          </button>
        ))}
      </fieldset>

      <p className="hint">
        Zone 1 flashes at +0 ms, Zone 2 at +{settings.stepDelayMs} ms, Zone 3 at +{2 * settings.stepDelayMs} ms. The whole ripple lasts{' '}
        {(spanMs / 1000).toFixed(1)} s after the packet ends.
      </p>
    </div>
  );
}
