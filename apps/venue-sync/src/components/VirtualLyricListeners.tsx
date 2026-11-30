import { useVirtualLyricListener } from '../hooks/useVirtualLyricListener';
import { LyricsViewport } from './LyricsViewport';

/** Simulated listeners with different clock drift, so the same cue yields a different delta on each. */
const LISTENERS = [
  { name: 'Listener A (clock on time)', rate: 1 },
  { name: 'Listener B (clock +2.0% fast)', rate: 1.02 },
  { name: 'Listener C (clock 1.5% slow)', rate: 0.985 },
] as const;

function Listener({ name, rate, enabled }: { readonly name: string; readonly rate: number; readonly enabled: boolean }) {
  const lyric = useVirtualLyricListener(enabled, rate);
  return <LyricsViewport lyric={lyric} compact caption={name} />;
}

/** Three virtual listeners on the in-memory bus, all following the same lyric cues. */
export function VirtualLyricListeners({ enabled }: { readonly enabled: boolean }) {
  return (
    <div className="lyric-listeners">
      {LISTENERS.map((l) => (
        <Listener key={l.name} name={l.name} rate={l.rate} enabled={enabled} />
      ))}
    </div>
  );
}
