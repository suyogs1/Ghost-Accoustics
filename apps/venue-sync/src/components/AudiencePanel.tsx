import type { AudienceControls } from '../hooks/useAudienceLink';
import type { StageControls } from '../hooks/useStageLink';
import { paletteColor, readableTextOn, severityName, stageStateName } from '../venue/cues';
import { ZONES } from '../wave/zones';
import { useState } from 'react';
import { CueButtons } from './CueButtons';
import { LyricTriggers } from './LyricTriggers';
import { LyricsViewport } from './LyricsViewport';
import { VirtualLyricListeners } from './VirtualLyricListeners';
import { ReceivedSummary } from './ReceivedSummary';
import { VirtualPhones } from './VirtualPhones';
import { WaveControls } from './WaveControls';
import { WaveTelemetry } from './WaveTelemetry';
import { ZoneSelector } from './ZoneSelector';

interface Props {
  readonly audience: AudienceControls;
  readonly stage: StageControls;
  readonly loopback: boolean;
  readonly zone: number;
  readonly onZone: (index: number) => void;
}

export function AudiencePanel({ audience, stage, loopback, zone, onZone }: Props) {
  const { status, event } = audience;
  const listening = status === 'listening';
  const [lyricsView, setLyricsView] = useState(false);

  return (
    <div className="panel-grid">
      <div className="zone-bar">
        <ZoneSelector zone={zone} onChange={onZone} />
      </div>

      <div className="lyrics-toggle">
        <button type="button" className="btn btn-toggle" aria-pressed={lyricsView} onClick={() => setLyricsView((v) => !v)}>
          Live Lyrics View: {lyricsView ? 'ON' : 'OFF'}
        </button>
      </div>

      {lyricsView && (
        <div className="lyrics-wrap">
          <LyricsViewport lyric={audience.lyric} />
        </div>
      )}

      <section className="hero">
        {!listening ? (
          <>
            <button
              type="button"
              className="btn btn-join"
              onClick={() => void audience.join()}
              disabled={status === 'joining'}
            >
              {status === 'joining' ? 'Joining...' : 'Join Arena (Listen)'}
            </button>
            <p className="hero-note">
              {loopback
                ? 'Loopback Simulation: listens to the in-page stage, no microphone needed.'
                : 'Tap to allow the microphone. Keep this screen open and your volume up.'}
            </p>
          </>
        ) : event === null ? (
          <>
            <p className="hero-status">
              <span className="pulse-dot" aria-hidden="true" /> Listening for cues
            </p>
            <p className="hero-note">Waiting for the stage. The screen reacts the instant a frame decodes.</p>
          </>
        ) : event.kind === 'lyric' ? (
          <div aria-live="assertive">
            <p className="hero-kicker">Lyric cue, Song #{event.lyric.songId}</p>
            <p className="hero-state">LYRIC</p>
            <p className="hero-note">
              {lyricsView ? 'Following the lyrics above.' : 'Turn on Live Lyrics View to follow along.'}
            </p>
          </div>
        ) : event.kind === 'wave' ? (
          <div aria-live="assertive">
            <p className="hero-kicker">Wave #{event.wave.cueId}</p>
            <p className="hero-state">WAVE</p>
            <p className="hero-note">
              {ZONES[zone]?.label}: flashes at +{zone * event.wave.stepDelayMs} ms
            </p>
          </div>
        ) : event.kind === 'cue' ? (
          <div aria-live="assertive">
            <p className="hero-kicker">Cue #{event.cue.cueId}</p>
            <p className="hero-state">{stageStateName(event.cue.stageState)}</p>
            <p className="hero-note">
              Accent{' '}
              <span
                className="swatch swatch-inline"
                style={{ background: paletteColor(event.cue.accentColor), color: readableTextOn(event.cue.accentColor) }}
              >
                {event.cue.accentColor}
              </span>
            </p>
          </div>
        ) : (
          <div aria-live="assertive">
            <p className="hero-kicker">Alert #{event.beacon.alertId}</p>
            <p className="hero-state">{severityName(event.beacon.severity)}</p>
          </div>
        )}
        {listening && (
          <button type="button" className="btn btn-quiet" onClick={() => void audience.leave()}>
            Leave
          </button>
        )}
      </section>

      {audience.warning && <p className="alert alert-warn">{audience.warning}</p>}
      {audience.error && (
        <p className="alert alert-error" role="alert">
          {audience.error}
        </p>
      )}

      <WaveTelemetry wave={audience.wave} />

      <ReceivedSummary event={event} stats={audience.stats} loopback={loopback} />

      {audience.history.length > 1 && (
        <section className="card">
          <h2 className="card-title">Recent</h2>
          <ol className="history">
            {audience.history.slice(1).map((h) => (
              <li key={`${h.arrivedAt}-${h.seq}`}>
                {h.kind === 'cue'
                  ? `${stageStateName(h.cue.stageState)} cue #${h.cue.cueId}`
                  : h.kind === 'wave'
                    ? `Wave #${h.wave.cueId}`
                    : h.kind === 'lyric'
                      ? `Lyric cue: stanza ${h.lyric.stanzaIdx}, line ${h.lyric.lineIdx}`
                      : `ALERT ${severityName(h.beacon.severity)}`}
                <span className="muted">
                  {' '}
                  {new Date(h.arrivedAt).toLocaleTimeString([], { hour12: false })}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {loopback && (
        <section className="card">
          <h2 className="card-title">Loopback test controls</h2>
          <p className="hint">Send a cue from the in-page stage and watch this screen react.</p>
          <CueButtons stage={stage} compact />
          <div className="wave-compact">
            <WaveControls stage={stage} compact />
          </div>
          <h3 className="subhead">Simulated phones</h3>
          <VirtualPhones enabled />
          <h3 className="subhead">Lyric cues</h3>
          <LyricTriggers stage={stage} compact />
          <h3 className="subhead">Simulated listeners</h3>
          <VirtualLyricListeners enabled />
        </section>
      )}
    </div>
  );
}
