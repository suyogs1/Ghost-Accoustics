import { useCallback, useEffect, useRef, useState } from 'react';
import type { AcousticProfile, LinkState, LoopbackBus } from '@ghost-acoustics/core';
import { Opcode } from '@ghost-acoustics/schema-compiler/generated/opcodes';
import {
  IOT_PROVISION_PAYLOAD_BYTES,
  packIotProvision,
} from '@ghost-acoustics/schema-compiler/generated/serializers';
import type { SimulatedSpectrum } from '../components/spectrum';
import { deviceAddress, PHONE_ADDRESS, provisionCost, randomToken } from '../iot/provision';
import { createNodeSocket } from '../link/nodeSocket';
import type { NodeSocket } from '../link/nodeSocket';
import { clampToBytes, encodeText } from '../whisper/text';
import type { NodeStatus } from './useWhisperNode';

export type ProvisionPhase = 'idle' | 'queued' | 'transmitting' | 'awaiting-ack' | 'provisioned' | 'failed';

export interface ProvisionAttempt {
  readonly deviceId: number;
  readonly networkToken: number;
  readonly setupKey: string;
  readonly frameBytes: number;
  readonly estimatedSeconds: number;
  readonly phase: ProvisionPhase;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly txStartedAt: number | null;
  /** Beacon start to ACK arrival, ms. */
  readonly rttMs: number | null;
  readonly attempts: number;
  /** How loud the device's ACK came back (live audio only). */
  readonly ackPeakDb: number | null;
  readonly ackSnrDb: number | null;
}

export interface Provisioner {
  readonly status: NodeStatus;
  readonly linkState: LinkState;
  readonly attempt: ProvisionAttempt | null;
  readonly analyser: AnalyserNode | null;
  readonly error: string | null;
  readonly warning: string | null;
  start(): Promise<void>;
  provision(input: { deviceId: number; setupKey: string }): void;
}

export interface ProvisionerOptions {
  readonly enabled: boolean;
  readonly kind: 'live' | 'loopback';
  readonly bus: LoopbackBus;
  readonly spectrum: SimulatedSpectrum;
  readonly profile: AcousticProfile;
  readonly lossPercent: number;
  readonly volume: number;
}

const NAME = 'provisioner';

function describeError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'NotAllowedError') {
    return 'Microphone permission was denied. Allow it in the browser settings and try again.';
  }
  if (!window.isSecureContext) return 'The microphone needs a secure (https) connection.';
  return err instanceof Error ? err.message : String(err);
}

/** Role A: the phone that sends provisioning beacons and waits for the device's ACK chirp. */
export function useProvisioner(options: ProvisionerOptions): Provisioner {
  const { enabled, kind, bus, spectrum } = options;
  const nodeRef = useRef<NodeSocket | null>(null);
  const profileRef = useRef(options.profile);

  const [status, setStatus] = useState<NodeStatus>('off');
  const [linkState, setLinkState] = useState<LinkState>('IDLE');
  const [attempt, setAttempt] = useState<ProvisionAttempt | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  useEffect(() => {
    profileRef.current = options.profile;
    nodeRef.current?.socket.setProfile(options.profile);
    spectrum.setProfile(options.profile);
  }, [options.profile, spectrum, kind, enabled]);

  useEffect(() => {
    setAttempt(null);
    setStatus('off');
    setLinkState('IDLE');
    setAnalyser(null);
    setError(null);
    setWarning(null);
    if (!enabled) return;

    const node = createNodeSocket({
      name: NAME,
      address: PHONE_ADDRESS,
      kind,
      bus,
      profile: profileRef.current,
      onWarning: setWarning,
    });
    nodeRef.current = node;
    const { socket } = node;

    const off = [
      socket.on('state', (state) => {
        setLinkState(state);
        if (kind === 'loopback') spectrum.setTransmitting(NAME, state === 'TRANSMITTING');
      }),
      socket.on('airtime', (event) => {
        // The beacon has finished playing: now we wait for the device's chirp.
        if (event.kind === 'data') setAttempt((a) => (a && a.phase === 'transmitting' ? { ...a, phase: 'awaiting-ack' } : a));
      }),
      socket.on('ack', ({ rx }) => {
        setAttempt((a) =>
          a ? { ...a, ackPeakDb: rx?.peakLevelDb ?? a.ackPeakDb, ackSnrDb: rx?.snrDb ?? a.ackSnrDb } : a,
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
  }, [kind, enabled, bus, spectrum]);

  useEffect(() => {
    nodeRef.current?.loop?.setLossRate(options.lossPercent / 100);
  }, [options.lossPercent, kind, enabled]);

  useEffect(() => {
    nodeRef.current?.live?.setVolume(options.volume);
  }, [options.volume, kind, enabled]);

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

  const provision = useCallback((input: { deviceId: number; setupKey: string }) => {
    const node = nodeRef.current;
    if (!node) return;

    const key = clampToBytes(input.setupKey.trim(), 8);
    const keyBytes = encodeText(key);
    const networkToken = randomToken();
    const payload = new Uint8Array(IOT_PROVISION_PAYLOAD_BYTES);
    const written = packIotProvision({ deviceId: input.deviceId, networkToken, setupKey: keyBytes }, payload);
    const cost = provisionCost(keyBytes.length);

    setAttempt({
      deviceId: input.deviceId,
      networkToken,
      setupKey: key,
      frameBytes: cost.frameBytes,
      estimatedSeconds: cost.airtimeSeconds,
      phase: 'queued',
      attempt: 0,
      maxAttempts: 0,
      txStartedAt: null,
      rttMs: null,
      attempts: 0,
      ackPeakDb: null,
      ackSnrDb: null,
    });

    node.socket
      .send(deviceAddress(input.deviceId), Opcode.IOT_PROVISION, payload.slice(0, written), {
        onTransmit: (info) =>
          setAttempt((a) =>
            a
              ? {
                  ...a,
                  phase: 'transmitting',
                  attempt: info.attempt,
                  maxAttempts: info.maxAttempts,
                  txStartedAt: info.startedAt,
                  estimatedSeconds: info.estimatedSeconds,
                }
              : a,
          ),
      })
      .then((result) =>
        setAttempt((a) =>
          a ? { ...a, phase: result.delivered ? 'provisioned' : 'failed', rttMs: result.rttMs, attempts: result.attempts } : a,
        ),
      )
      .catch((err: unknown) => {
        setAttempt((a) => (a ? { ...a, phase: 'failed' } : a));
        setError(describeError(err));
      });
  }, []);

  return { status, linkState, attempt, analyser, error, warning, start, provision };
}
