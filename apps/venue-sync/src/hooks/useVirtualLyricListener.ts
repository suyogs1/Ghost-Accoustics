import { useEffect, useState } from 'react';
import { createAudienceLink } from '../link/links';
import { LyricEngine, idleLyricState } from '../lyrics/LyricEngine';
import type { LyricState } from '../lyrics/LyricEngine';
import { decodeVenueFrame } from '../venue/decode';

/**
 * One simulated listener for Loopback Simulation: its own audience socket and its own
 * LyricEngine. `clockRate` makes its free-running clock deliberately fast or slow, so each
 * listener reports a different clock delta when the same cue reaches all of them.
 */
export function useVirtualLyricListener(enabled: boolean, clockRate: number): LyricState {
  const [lyric, setLyric] = useState<LyricState>(idleLyricState);

  useEffect(() => {
    if (!enabled) {
      setLyric(idleLyricState());
      return;
    }
    const engine = new LyricEngine(setLyric, clockRate);
    const socket = createAudienceLink({ loopback: true, profile: 'audible-fast', onWarning: () => undefined });
    const off = socket.on('packet', (frame) => {
      const decoded = decodeVenueFrame(frame);
      if (decoded?.kind === 'lyric') engine.sync(decoded.lyric, decoded.arrivedAt);
    });
    const ready = socket.start();

    return () => {
      off();
      engine.reset();
      // Let an in-flight start() settle before stopping so nothing stays attached to the bus.
      void ready.catch(() => undefined).then(() => socket.stop());
    };
  }, [enabled, clockRate]);

  return lyric;
}
