import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { MORSE_FREQUENCY_HZ, MORSE_MAX_CHARS, morseDurationMs, textToMorse } from '@ghost-acoustics/core';
import type { TelegraphLine } from '../hooks/useWhisperNode';

interface Props {
  readonly lines: readonly TelegraphLine[];
  readonly busy: boolean;
  readonly canSend: boolean;
  /** Silent Ghost filters out 800 Hz, so Morse is disabled there. */
  readonly blockedReason: string | null;
  readonly onSend: (text: string) => void;
}

/** Retro telegraph key, used as the icon for every telegraph line. */
function TelegraphIcon() {
  return (
    <svg className="telegraph-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <rect x="2" y="17" width="20" height="4" rx="1" fill="currentColor" opacity="0.55" />
      <path d="M5 16 L17 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="18.5" cy="10.5" r="2.5" fill="currentColor" />
      <rect x="4" y="14" width="3" height="3" fill="currentColor" />
    </svg>
  );
}

const PRESETS = ['SOS', 'GHO', '0X01'] as const;

function preview(text: string): { morse: string; ms: number } | null {
  try {
    return { morse: textToMorse(text), ms: morseDurationMs(text) };
  } catch {
    return null;
  }
}

/** Collapsible "Resurrection Fallback" card: sends and logs Morse beacons. */
export function TelegraphCard({ lines, busy, canSend, blockedReason, onSend }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('SOS');
  const panelId = useId();
  const p = preview(text);
  const disabled = !canSend || busy || p === null || blockedReason !== null;

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!disabled) onSend(text);
  };

  return (
    <section className="card telegraph">
      <h3 className="telegraph-title">
        <button type="button" className="telegraph-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
          <TelegraphIcon />
          <span>Resurrection Fallback: Acoustic Telegraph</span>
          <span className="telegraph-caret" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
        </button>
      </h3>

      {open && (
        <div id={panelId} className="telegraph-body">
          <p className="hint">
            When the modem can't get through, fall back to 1840s technology: plain {MORSE_FREQUENCY_HZ} Hz Morse, decoded by
            the listener's spectrum analyser. Up to {MORSE_MAX_CHARS} characters, A-Z and 0-9.
          </p>
          <form className="telegraph-form" onSubmit={submit}>
            <label htmlFor={`${panelId}-text`} className="sr-only">
              Telegraph code
            </label>
            <input
              id={`${panelId}-text`}
              className="id-input telegraph-input"
              value={text}
              maxLength={MORSE_MAX_CHARS}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              onChange={(e) => setText(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MORSE_MAX_CHARS))}
            />
            <div className="telegraph-presets" role="group" aria-label="Presets">
              {PRESETS.map((preset) => (
                <button key={preset} type="button" className="btn btn-small" onClick={() => setText(preset)}>
                  {preset}
                </button>
              ))}
            </div>
            <button type="submit" className="btn btn-primary btn-wide" disabled={disabled}>
              {busy ? 'Keying...' : 'Send CW Telegraph (Morse Fallback)'}
            </button>
          </form>
          <p className="composer-cost">
            {p ? (
              <>
                <span className="morse-glyphs">{p.morse}</span> ≈ {(p.ms / 1000).toFixed(2)} s on air
              </>
            ) : (
              'Type 1-4 characters'
            )}
          </p>
          {blockedReason && <p className="alert alert-warn">{blockedReason}</p>}
        </div>
      )}

      {(open || lines.length > 0) && (
        <ol className="telegraph-log" aria-label="Telegraph terminal" aria-live="polite">
          {lines.length === 0 && <li className="muted">-- line quiet --</li>}
          {lines.map((l) => (
            <li key={l.id} className={`tg tg-${l.direction}`}>
              <TelegraphIcon />
              <span className="tg-dir">{l.direction === 'rx' ? 'RX' : l.direction === 'tx' ? 'TX' : '!!'}</span>
              <span className="tg-text">{l.text}</span>
              <span className="tg-morse">{l.morse}</span>
              {l.durationMs !== undefined && <span className="tg-ms">{(l.durationMs / 1000).toFixed(2)} s</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
