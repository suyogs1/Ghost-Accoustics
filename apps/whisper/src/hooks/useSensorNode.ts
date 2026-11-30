import { useCallback, useEffect, useRef, useState } from 'react';
import type { AcousticProfile, LinkState, LoopbackBus, ReceivedFrame } from '@ghost-acoustics/core';
import { Opcode } from '@ghost-acoustics/schema-compiler/generated/opcodes';
import { unpackIotProvision } from '@ghost-acoustics/schema-compiler/generated/serializers';
import type { SimulatedSpectrum } from '../components/spectrum';
import { beaconAcceptable, deviceAddress, hex16, hex32 } from '../iot/provision';
import { createNodeSocket } from '../link/nodeSocket';
import type { NodeSocket } from '../link/nodeSocket';
import { decodeText } from '../whisper/text';
import type { NodeStatus } from './useWhisperNode';

export type LedState = 'awaiting' | 'provisioned';

export interface ProvisionRecord {
  readonly deviceId: number;
  readonly networkToken: number;
  readonly setupKey: string;
  readonly frameBytes: number;
  readonly receivedAt: number;
  /** Frame passed the CRC-32 check (the decoder drops anything that does not). */
  readonly crcOk: true;
  /** Device ID matched, token and key present. Addressing and sanity, not authentication. */
  readonly tokenVerified: boolean;
  readonly verifyNote: string;
  readonly peakDb: number | null;
  readonly snrDb: number | null;
  /** Beacon decoded until the ACK chirp finished playing, ms. */
  readonly ackTurnaroundMs: number | null;
}

export interface SensorNode {
  readonly status: NodeStatus;
  readonly linkState: LinkState;
  readonly led: LedState;
  readonly record: ProvisionRecord | null;
  /** Human-readable device console, newest last. */
  readonly log: readonly string[];
  /** Beacons heard and refused. */
  readonly rejected: number;
  readonly analyser: AnalyserNode | null;
  readonly error: string | null;
  readonly warning: string | null;
  start(): Promise<void>;
  /** Factory reset: forget the credentials and go back to waiting. */
  reset(): void;
}

export interface SensorOptions {
  readonly enabled: boolean;
  readonly kind: 'live' | 'loopback';
  readonly bus: LoopbackBus;
  readonly spectrum: SimulatedSpectrum;
  readonly profile: AcousticProfile;
  readonly lossPercent: number;
  readonly volume: number;
  /** The ID printed on the device. */
  readonly deviceId: number;
}

const NAME = 'sensor';
const BOOT_LOG = ['[boot] screenless node up', '[radio] listening for a proximity beacon'] as const;

function describeError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'NotAllowedError') {
    return 'Microphone permission was denied. Allow it in the browser settings and try again.';
  }
  if (!window.isSecureContext) return 'The microphone needs a secure (https) connection.';
  return err instanceof Error ? err.message : String(err);
}

/** Role B: a headless sensor that provisions itself from an acoustic beacon and chirps an ACK back. */
export function useSensorNode(options: SensorOptions): SensorNode {
  const { enabled, kind, bus, spectrum, deviceId } = options;
  const nodeRef = useRef<NodeSocket | null>(null);
  const profileRef = useRef(options.profile);
  const deviceIdRef = useRef(deviceId);
  const decodedAtRef = useRef<number | null>(null);

  const [status, setStatus] = useState<NodeStatus>('off');
  const [linkState, setLinkState] = useState<LinkState>('IDLE');
  const [led, setLed] = useState<LedState>('awaiting');
  const [record, setRecord] = useState<ProvisionRecord | null>(null);
  const [log, setLog] = useState<readonly string[]>(BOOT_LOG);
  const [rejected, setRejected] = useState(0);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const addLog = useCallback((...lines: string[]) => setLog((prev) => [...prev, ...lines].slice(-14)), []);

  useEffect(() => {
    profileRef.current = options.profile;
    nodeRef.current?.socket.setProfile(options.profile);
    spectrum.setProfile(options.profile);
  }, [options.profile, spectrum, kind, enabled, deviceId]);

  useEffect(() => {
    deviceIdRef.current = deviceId;
    setLed('awaiting');
    setRecord(null);
    setLog(BOOT_LOG);
    setRejected(0);
    setStatus('off');
    setLinkState('IDLE');
    setAnalyser(null);
    setError(null);
    setWarning(null);
    decodedAtRef.current = null;
    if (!enabled) return;

    // The ACK is only chirped for beacons this device accepts, so a refused beacon fails visibly on the phone.
    const shouldAck = (frame: ReceivedFrame): boolean => {
      if (frame.opcode !== Opcode.IOT_PROVISION) return true;
      try {
        return beaconAcceptable(unpackIotProvision(frame.payload, { deviceId: 0, networkToken: 0, setupKey: new Uint8Array(0) }), deviceIdRef.current).ok;
      } catch {
        return false;
      }
    };

    const node = createNodeSocket({
      name: NAME,
      address: deviceAddress(deviceId),
      kind,
      bus,
      profile: profileRef.current,
      onWarning: setWarning,
      shouldAck,
    });
    nodeRef.current = node;
    const { socket } = node;

    const off = [
      socket.on('state', (state) => {
        setLinkState(state);
        if (kind === 'loopback') spectrum.setTransmitting(NAME, state === 'TRANSMITTING');
      }),
      socket.on('airtime', (event) => {
        if (event.kind !== 'ack' || decodedAtRef.current === null) return;
        const turnaround = Math.round(event.startedAt + event.measured * 1000 - decodedAtRef.current);
        decodedAtRef.current = null;
        setRecord((r) => (r ? { ...r, ackTurnaroundMs: turnaround } : r));
        addLog(`[ack] chirp sent (${turnaround} ms after decode)`);
      }),
      socket.on('packet', (frame) => {
        if (frame.opcode !== Opcode.IOT_PROVISION) return;
        let beacon;
        try {
          beacon = unpackIotProvision(frame.payload, { deviceId: 0, networkToken: 0, setupKey: new Uint8Array(0) });
        } catch {
          addLog('[rx] malformed beacon, ignored');
          return;
        }
        const verdict = beaconAcceptable(beacon, deviceIdRef.current);
        addLog(`[rx] beacon ${frame.payload.length + 12} B, CRC-32 OK`);
        if (!verdict.ok) {
          setRejected((n) => n + 1);
          addLog(`[auth] refused: ${verdict.reason}`);
          return;
        }
        decodedAtRef.current = performance.now();
        const setupKey = decodeText(beacon.setupKey);
        setRecord({
          deviceId: beacon.deviceId,
          networkToken: beacon.networkToken,
          setupKey,
          frameBytes: frame.payload.length + 12,
          receivedAt: frame.receivedAtMs,
          crcOk: true,
          tokenVerified: true,
          verifyNote: verdict.reason,
          peakDb: frame.rx?.peakLevelDb ?? null,
          snrDb: frame.rx?.snrDb ?? null,
          ackTurnaroundMs: null,
        });
        setLed('provisioned');
        addLog(
          `[auth] ${verdict.reason}`,
          `[cfg] token ${hex32(beacon.networkToken)} stored for ${hex16(beacon.deviceId)}`,
          `[cfg] setup key "${setupKey}" extracted`,
          '[net] connected',
        );
      }),
    ];

    let disposed = false;
    let ready: Promise<void> | null = null;
    if (kind === 'loopback') {
      ready = socket.start().then(() => {
        if (!disposed) setStatus('ready');
      });
    }

    return () => {
      disposed = true;
      off.forEach((unsubscribe) => unsubscribe());
      spectrum.setTransmitting(NAME, false);
      nodeRef.current = null;
      void (ready ?? Promise.resolve()).catch(() => undefined).then(() => socket.stop());
    };
  }, [kind, enabled, bus, spectrum, deviceId, addLog]);

  useEffect(() => {
    nodeRef.current?.loop?.setLossRate(options.lossPercent / 100);
  }, [options.lossPercent, kind, enabled, deviceId]);

  useEffect(() => {
    nodeRef.current?.live?.setVolume(options.volume);
  }, [options.volume, kind, enabled, deviceId]);

  const start = useCallback(async () => {
    const node = nodeRef.current;
    if (!node || node.socket.state !== 'IDLE') return;
    setStatus('starting');
    setError(null);
    try {
      await node.socket.start();
      if (nodeRef.current !== node) return;
      setAnalyser(node.socket.analyser);
      setStatus('ready');
    } catch (err) {
      if (nodeRef.current === node) {
        setError(describeError(err));
        setStatus('error');
      }
    }
  }, []);

  const reset = useCallback(() => {
    setLed('awaiting');
    setRecord(null);
    setRejected(0);
    decodedAtRef.current = null;
    setLog([...BOOT_LOG, '[reset] credentials erased']);
  }, []);

  return { status, linkState, led, record, log, rejected, analyser, error, warning, start, reset };
}
