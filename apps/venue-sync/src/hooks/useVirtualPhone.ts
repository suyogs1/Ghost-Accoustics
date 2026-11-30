import { useEffect, useRef, useState } from 'react';
import { createAudienceLink } from '../link/links';
import { decodeVenueFrame } from '../venue/decode';
import { IDLE_WAVE, WaveRunner } from '../wave/WaveRunner';
import type { WaveState } from '../wave/WaveRunner';

/**
 * One simulated phone for Loopback Simulation: its own audience socket on the in-memory bus,
 * pinned to a zone, running the same WaveRunner a real phone runs. Three of these show the
 * single broadcast arriving everywhere at once, then rippling out by zone.
 */
export function useVirtualPhone(enabled: boolean, zoneIndex: number): WaveState {
  const [wave, setWave] = useState<WaveState>(IDLE_WAVE);
  const zoneRef = useRef(zoneIndex);

  useEffect(() => {
    zoneRef.current = zoneIndex;
  }, [zoneIndex]);

  useEffect(() => {
    if (!enabled) {
      setWave(IDLE_WAVE);
      return;
    }
    const runner = new WaveRunner(setWave);
    const socket = createAudienceLink({ loopback: true, profile: 'audible-fast', onWarning: () => undefined });
    const off = socket.on('packet', (frame) => {
      const decoded = decodeVenueFrame(frame);
      if (decoded?.kind === 'wave') {
        runner.arm(decoded.wave, zoneRef.current, { arrivedAt: decoded.arrivedAt, crc: decoded.crc });
      }
    });
    const ready = socket.start();

    return () => {
      off();
      runner.cancel();
      // Let an in-flight start() settle before stopping so nothing stays attached to the bus.
      void ready.catch(() => undefined).then(() => socket.stop());
    };
  }, [enabled]);

  return wave;
}
