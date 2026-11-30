import { useCallback, useEffect, useRef, useState } from 'react';
import type { AcousticProfile, AcousticSocket } from '@ghost-acoustics/core';
import { createAudienceLink } from '../link/links';
import { decodeVenueFrame } from '../venue/decode';
import { LyricEngine, idleLyricState } from '../lyrics/LyricEngine';
import type { LyricState } from '../lyrics/LyricEngine';
import { IDLE_WAVE, WaveRunner } from '../wave/WaveRunner';
import type { WaveState } from '../wave/WaveRunner';
import type { ReceivedEvent } from '../venue/decode';

export type AudienceStatus = 'off' | 'joining' | 'listening' | 'error';

export interface AudienceStats {
  readonly accepted: number;
  /** Frames rejected by the decoder (bad CRC, length or sync). */
  readonly rejected: number;
  /** Frames heard while transmitting/draining (should stay 0 on a listener). */
  readonly selfInterference: number;
}

const NO_STATS: AudienceStats = { accepted: 0, rejected: 0, selfInterference: 0 };
const HISTORY_LIMIT = 8;

export interface AudienceControls {
  readonly status: AudienceStatus;
  readonly event: ReceivedEvent | null;
  /** Increments on every accepted frame so effects can retrigger even for repeated cues. */
  readonly eventCount: number;
  readonly history: readonly ReceivedEvent[];
  readonly stats: AudienceStats;
  readonly error: string | null;
  readonly warning: string | null;
  /** This phone's part of the current audience wave (flashes after zone * stepDelay). */
  readonly wave: WaveState;
  /** Where this phone is in the lyric pack (cue-driven, free-running in between). */
  readonly lyric: LyricState;
  /** Opens the microphone (live) or attaches to the in-memory bus (loopback). Call from a tap. */
  join(): Promise<void>;
  leave(): Promise<void>;
  dismiss(): void;
}

export function useAudienceLink(loopback: boolean, profile: AcousticProfile, zoneIndex: number): AudienceControls {
  const socketRef = useRef<AcousticSocket | null>(null);
  const offRef = useRef<(() => void)[]>([]);
  const joiningRef = useRef<Promise<void> | null>(null);
  const loopbackRef = useRef(loopback);
  const profileRef = useRef(profile);
  const zoneRef = useRef(zoneIndex);
  const [wave, setWave] = useState<WaveState>(IDLE_WAVE);
  const runnerRef = useRef<WaveRunner | null>(null);
  runnerRef.current ??= new WaveRunner(setWave);
  const [lyric, setLyric] = useState<LyricState>(idleLyricState);
  const lyricRef = useRef<LyricEngine | null>(null);
  lyricRef.current ??= new LyricEngine(setLyric);

  const [status, setStatus] = useState<AudienceStatus>('off');
  const [event, setEvent] = useState<ReceivedEvent | null>(null);
  const [eventCount, setEventCount] = useState(0);
  const [history, setHistory] = useState<readonly ReceivedEvent[]>([]);
  const [stats, setStats] = useState<AudienceStats>(NO_STATS);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const teardown = useCallback(async () => {
    const socket = socketRef.current;
    socketRef.current = null;
    offRef.current.forEach((unsubscribe) => unsubscribe());
    offRef.current = [];
    const pending = joiningRef.current;
    joiningRef.current = null;
    await pending?.catch(() => undefined);
    await socket?.stop();
  }, []);

  const leave = useCallback(async () => {
    runnerRef.current?.reset();
    lyricRef.current?.reset();
    await teardown();
    setStatus('off');
  }, [teardown]);

  const join = useCallback(async () => {
    if (socketRef.current) return;
    setStatus('joining');
    setError(null);
    setStats(NO_STATS);
    const socket = createAudienceLink({ loopback: loopbackRef.current, profile: profileRef.current, onWarning: setWarning });
    socketRef.current = socket;
    offRef.current = [
      socket.on('packet', (frame) => {
        const decoded = decodeVenueFrame(frame);
        if (!decoded) return;
        if (decoded.kind === 'wave') {
          // T0 is taken inside arm(): the moment this packet decoded.
          runnerRef.current?.arm(decoded.wave, zoneRef.current, { arrivedAt: decoded.arrivedAt, crc: decoded.crc });
        }
        if (decoded.kind === 'lyric') lyricRef.current?.sync(decoded.lyric, decoded.arrivedAt);
        setEvent(decoded);
        setEventCount((n) => n + 1);
        setHistory((prev) => [decoded, ...prev].slice(0, HISTORY_LIMIT));
        setStats((s) => ({ ...s, accepted: s.accepted + 1 }));
        if (decoded.kind === 'emergency') navigator.vibrate?.([300, 120, 300, 120, 600]);
      }),
      socket.on('drop', ({ reason }) => {
        if (reason === 'BadCrc' || reason === 'BadLength' || reason === 'BadSync') {
          setStats((s) => ({ ...s, rejected: s.rejected + 1 }));
        } else if (reason === 'half-duplex') {
          setStats((s) => ({ ...s, selfInterference: s.selfInterference + 1 }));
        }
      }),
    ];
    const joining = socket.start();
    joiningRef.current = joining;
    try {
      await joining;
      if (socketRef.current === socket) setStatus('listening');
    } catch (err) {
      if (socketRef.current === socket) {
        socketRef.current = null;
        offRef.current.forEach((unsubscribe) => unsubscribe());
        offRef.current = [];
        setError(describeMicError(err));
        setStatus('error');
      }
    }
  }, []);

  useEffect(() => {
    zoneRef.current = zoneIndex;
  }, [zoneIndex]);

  useEffect(() => {
    const runner = runnerRef.current;
    const lyrics = lyricRef.current;
    return () => {
      runner?.cancel();
      lyrics?.reset();
    };
  }, []);

  // The receive filter follows the profile live, without rejoining.
  useEffect(() => {
    profileRef.current = profile;
    socketRef.current?.setProfile(profile);
  }, [profile]);

  // Switching transport drops the current session; the user rejoins explicitly.
  useEffect(() => {
    loopbackRef.current = loopback;
    return () => {
      // Reset status synchronously: an async reset could land after a rejoin and mask it.
      void teardown();
      setStatus('off');
    };
  }, [loopback, teardown]);

  return {
    status,
    event,
    eventCount,
    history,
    stats,
    error,
    warning,
    wave,
    lyric,
    join,
    leave,
    dismiss: () => setEvent(null),
  };
}

function describeMicError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError') return 'Microphone permission was denied. Allow it in the browser settings and tap Join again.';
    if (err.name === 'NotFoundError') return 'No microphone was found on this device.';
  }
  if (!window.isSecureContext) return 'The microphone needs a secure (https) connection.';
  return err instanceof Error ? err.message : String(err);
}
