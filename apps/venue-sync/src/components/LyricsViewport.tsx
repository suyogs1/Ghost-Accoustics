import { Fragment, useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { LyricState } from '../lyrics/LyricEngine';
import { flattenPack } from '../lyrics/pack';

interface Props {
  readonly lyric: LyricState;
  /** Smaller layout for the simulated listeners. */
  readonly compact?: boolean;
  /** Caption above the scroller (compact mode). */
  readonly caption?: string;
}

const signed = (ms: number): string => `${ms >= 0 ? '+' : ''}${ms}ms`;

/** `Synced Line #X (Song #Y) | Clock Delta: <ms>` */
export function lyricBadgeText(lyric: LyricState): string | null {
  const s = lyric.synced;
  if (!s) return null;
  if (s.lineNumber === 0) return `Unknown cue: Song #${s.songId}, stanza ${s.stanzaIdx}, line ${s.lineIdx}`;
  return `Synced Line #${s.lineNumber} (Song #${s.songId}) | Clock Delta: ${signed(s.clockDeltaMs)}${s.firstSync ? ' (first sync)' : ''}`;
}

/**
 * The lyric pack as a scrolling list. The lit line carries the kinetic typography, and the
 * list glides to keep it centred whenever a cue (or the phone's own clock) moves it.
 */
export function LyricsViewport({ lyric, compact = false, caption }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef(new Map<number, HTMLElement>());
  const lines = flattenPack(lyric.pack);
  const activeNumber = lyric.active?.lineNumber ?? 0;

  useEffect(() => {
    const scroller = scrollerRef.current;
    const el = lineRefs.current.get(activeNumber);
    if (!scroller || !el || activeNumber === 0) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = el.offsetTop - scroller.clientHeight / 2 + el.offsetHeight / 2;
    scroller.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
  }, [activeNumber, lyric.syncCount]);

  const badge = lyricBadgeText(lyric);
  const stanzaNames = lyric.pack.stanzas.map((s) => s.name);

  return (
    <section className={`lyrics ${compact ? 'lyrics-compact' : ''}`} aria-label={caption ?? 'Live lyrics'}>
      {caption && <h3 className="lyrics-caption">{caption}</h3>}
      <p className="lyric-badge" role="status">
        {badge ?? 'Waiting for the first lyric cue'}
      </p>
      <div className="lyric-scroller" ref={scrollerRef} tabIndex={0}>
        {lyric.pack.stanzas.map((stanza, stanzaIdx) => (
          <div key={stanza.name} className={`stanza ${lyric.active?.stanzaIdx === stanzaIdx ? 'is-current' : ''}`}>
            <h4 className="stanza-name">{stanzaNames[stanzaIdx]}</h4>
            {lines
              .filter((l) => l.stanzaIdx === stanzaIdx)
              .map((l) => {
                const state = l.lineNumber === activeNumber ? 'is-active' : activeNumber !== 0 && l.lineNumber < activeNumber ? 'is-past' : 'is-future';
                return (
                  <p
                    key={l.lineNumber}
                    className={`lyric-line ${state}`}
                    ref={(node) => {
                      if (node) lineRefs.current.set(l.lineNumber, node);
                      else lineRefs.current.delete(l.lineNumber);
                    }}
                    aria-current={state === 'is-active' ? 'true' : undefined}
                  >
                    {state === 'is-active' ? (
                      // Re-keyed per cue so the typography replays even when the same line is cued twice.
                      <span key={`${l.lineNumber}-${lyric.syncCount}`} className="kinetic">
                        {l.text.split(' ').map((word, i) => (
                          <Fragment key={i}>
                            <span className="kw" style={{ '--i': i } as CSSProperties}>
                              {word}
                            </span>{' '}
                          </Fragment>
                        ))}
                      </span>
                    ) : (
                      l.text
                    )}
                  </p>
                );
              })}
          </div>
        ))}
      </div>
    </section>
  );
}
