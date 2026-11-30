import { AcousticSocket, LoopbackChannel, WebAudioChannel } from '@ghost-acoustics/core';
import type { AcousticProfile, LoopbackBus, ReceivedFrame } from '@ghost-acoustics/core';
import { loadGgwave } from './ggwaveLoader';

export interface NodeSocketOptions {
  readonly name: string;
  /** Wire address, 1..255. */
  readonly address: number;
  readonly kind: 'live' | 'loopback';
  readonly bus: LoopbackBus;
  readonly profile: AcousticProfile;
  readonly onWarning: (message: string) => void;
  readonly shouldAck?: (frame: ReceivedFrame) => boolean;
}

export interface NodeSocket {
  readonly socket: AcousticSocket;
  readonly live: WebAudioChannel | null;
  readonly loop: LoopbackChannel | null;
}

/** One acoustic node: a socket over real audio (live) or the in-memory bus with real airtime (loopback). */
export function createNodeSocket(options: NodeSocketOptions): NodeSocket {
  const live =
    options.kind === 'live'
      ? new WebAudioChannel({ ggwaveFactory: loadGgwave, profile: options.profile, onWarning: options.onWarning })
      : null;
  // simulateAirtime: a packet really takes its airtime, so countdowns and round trips are honest.
  const loop = options.kind === 'loopback' ? new LoopbackChannel({ bus: options.bus, simulateAirtime: true }) : null;

  const socket = new AcousticSocket({
    peerId: `${options.name}-${options.address}`,
    peerByte: options.address,
    mode: options.kind,
    profile: options.profile,
    channel: (live ?? loop)!,
    ...(options.shouldAck ? { shouldAck: options.shouldAck } : {}),
  });
  return { socket, live, loop };
}
