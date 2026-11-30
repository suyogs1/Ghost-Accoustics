import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fc from 'fast-check';
import {
  AcousticSocket,
  CRC_BYTES,
  CoreOpcode,
  Flags,
  LoopbackBus,
  LoopbackChannel,
  crc32,
  decodeFrame,
  encodeFrame,
} from '../src/index';
import type { Frame } from '../src/index';
import { runProperty } from '../test-utils/pbt';

const SUITE = 'core';
const LOSS_RATE = 0.2;
const OPCODE = 0x11;

/** Deterministic PRNG (mulberry32) so a failing seed replays exactly. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Fast clocks: a 1000x bitrate and short guards keep each ARQ round in single-digit ms.
const FAST = { bitrateBps: 64_000, drainMs: 3, ackTurnaroundPadMs: 3, ackMarginMs: 10, maxRetries: 40 } as const;

interface Outcome {
  readonly received: number[];
  readonly delivered: boolean[];
  readonly lost: number;
  readonly attempts: number;
}

async function runLossyTransfer(seed: number, count: number, lossRate: number): Promise<Outcome> {
  const rand = prng(seed);
  const bus = new LoopbackBus();
  // The built-in loopback loss model drops a fraction of everything an endpoint would receive (data and ACKs).
  const aChannel = new LoopbackChannel({ bus, lossRate, random: rand });
  const bChannel = new LoopbackChannel({ bus, lossRate, random: rand });
  const a = new AcousticSocket({ peerId: 'alice', mode: 'loopback', channel: aChannel, ...FAST });
  const b = new AcousticSocket({ peerId: 'bob', mode: 'loopback', channel: bChannel, ...FAST });
  const received: number[] = [];
  b.on('packet', (frame) => {
    received.push(frame.payload[0]!);
  });
  await Promise.all([a.start(), b.start()]);

  const delivered: boolean[] = [];
  let attempts = 0;
  try {
    for (let i = 0; i < count; i++) {
      const result = await a.send('bob', OPCODE, Uint8Array.of(i));
      delivered.push(result.delivered);
      attempts += result.attempts;
    }
  } finally {
    await Promise.all([a.stop(), b.stop()]);
  }
  return { received, delivered, lost: aChannel.lossDrops + bChannel.lossDrops, attempts };
}

// ---- Invariant 4: Stop-and-Wait ARQ over a lossy loopback -------------------

test('PBT: ARQ delivers every frame exactly once, in order, at 20% packet loss', async () => {
  await runProperty(
    SUITE,
    'Stop-and-Wait ARQ at 20% loss',
    fc.asyncProperty(fc.integer({ min: 0, max: 0xffffffff }), fc.integer({ min: 1, max: 12 }), async (seed, count) => {
      const outcome = await runLossyTransfer(seed, count, LOSS_RATE);
      const expected = Array.from({ length: count }, (_, i) => i);
      assert.deepEqual(outcome.delivered, expected.map(() => true), 'every send must be ACKed');
      assert.deepEqual(outcome.received, expected, 'app layer must see each frame once, in order');
    }),
    { numRuns: 40 },
  );
});

test('ARQ: the loss model is real (frames are dropped and retransmitted)', async () => {
  const outcome = await runLossyTransfer(12345, 30, LOSS_RATE);
  assert.ok(outcome.lost > 0, 'expected some dropped packets');
  assert.ok(outcome.attempts > 30, 'expected retransmissions');
  assert.deepEqual(outcome.received, Array.from({ length: 30 }, (_, i) => i));
});

test('ARQ: reports delivered=false (no duplicates) when the peer is unreachable', async () => {
  const bus = new LoopbackBus();
  const a = new AcousticSocket({ peerId: 'alice', mode: 'loopback', loopback: { bus }, ...FAST, maxRetries: 2 });
  await a.start();
  const result = await a.send('nobody', OPCODE, Uint8Array.of(1));
  await a.stop();
  assert.equal(result.delivered, false);
  assert.equal(result.attempts, 3);
});

test('ARQ: rejects ACK frames with wrong opcode', async () => {
  const bus = new LoopbackBus();
  const aliceByte = 10;
  const targetByte = 20;
  const a = new AcousticSocket({
    peerId: 'alice',
    peerByte: aliceByte,
    mode: 'loopback',
    loopback: { bus },
    ...FAST,
    maxRetries: 0,
    ackMarginMs: 30,
  });
  const injector = new LoopbackChannel({ bus });
  await injector.start(() => undefined);
  await a.start();

  let ackEvents = 0;
  a.on('ack', () => {
    ackEvents++;
  });

  try {
    const result = await a.send(targetByte, OPCODE, Uint8Array.of(0x55), {
      onTransmit: ({ seq }) => {
        setTimeout(() => {
          const wrongOpcodeAck: Frame = {
            src: targetByte,
            dst: aliceByte,
            seq,
            flags: Flags.ACK,
            opcode: CoreOpcode.PING,
            payload: new Uint8Array(0),
          };
          void injector.transmit(encodeFrame(wrongOpcodeAck, { bitrateBps: FAST.bitrateBps }));
        }, FAST.drainMs + 2);
      },
    });
    assert.equal(result.delivered, false, 'ACK with wrong opcode must not settle send()');
    assert.equal(ackEvents, 0, 'ACK with wrong opcode must not emit ack event');
  } finally {
    await Promise.all([a.stop(), injector.stop()]);
  }
});

test('decodeFrame: rejects frames with non-zero reserved flag bits (0xf0)', () => {
  const bytes = encodeFrame({
    src: 10,
    dst: 20,
    seq: 1,
    flags: 0,
    opcode: OPCODE,
    payload: Uint8Array.of(0xab),
  });
  for (const bit of [0x10, 0x20, 0x40, 0x80, 0xf0]) {
    const tampered = bytes.slice();
    tampered[5] = bit;
    const end = tampered.length - CRC_BYTES;
    new DataView(tampered.buffer).setUint32(end, crc32(tampered, 0, end));
    const decoded = decodeFrame(tampered);
    assert.deepEqual(decoded, { ok: false, error: 'BadFlags' });
  }
});

test('ARQ: rejects ACK frames with Flags.ACK | Flags.BROADCAST', async () => {
  const bus = new LoopbackBus();
  const aliceByte = 10;
  const targetByte = 20;
  const a = new AcousticSocket({
    peerId: 'alice',
    peerByte: aliceByte,
    mode: 'loopback',
    loopback: { bus },
    ...FAST,
    maxRetries: 0,
    ackMarginMs: 30,
  });
  const injector = new LoopbackChannel({ bus });
  await injector.start(() => undefined);
  await a.start();

  let ackEvents = 0;
  a.on('ack', () => {
    ackEvents++;
  });

  try {
    const result = await a.send(targetByte, OPCODE, Uint8Array.of(0x77), {
      onTransmit: ({ seq }) => {
        setTimeout(() => {
          const ackBroadcastFrame: Frame = {
            src: targetByte,
            dst: aliceByte,
            seq,
            flags: Flags.ACK | Flags.BROADCAST,
            opcode: CoreOpcode.ACK,
            payload: new Uint8Array(0),
          };
          void injector.transmit(encodeFrame(ackBroadcastFrame, { bitrateBps: FAST.bitrateBps }));
        }, FAST.drainMs + 2);
      },
    });
    assert.equal(result.delivered, false, 'ACK|BROADCAST frame must not settle send()');
    assert.equal(ackEvents, 0, 'ACK|BROADCAST frame must not emit ack event');
  } finally {
    await Promise.all([a.stop(), injector.stop()]);
  }
});

test('ARQ: rejects ACK frames with simultaneous Flags.ACK | Flags.NACK', async () => {
  const bus = new LoopbackBus();
  const aliceByte = 10;
  const targetByte = 20;
  const a = new AcousticSocket({
    peerId: 'alice',
    peerByte: aliceByte,
    mode: 'loopback',
    loopback: { bus },
    ...FAST,
    maxRetries: 0,
    ackMarginMs: 30,
  });
  const injector = new LoopbackChannel({ bus });
  await injector.start(() => undefined);
  await a.start();

  let ackEvents = 0;
  a.on('ack', () => {
    ackEvents++;
  });

  try {
    const result = await a.send(targetByte, OPCODE, Uint8Array.of(0x66), {
      onTransmit: ({ seq }) => {
        setTimeout(() => {
          const ackNackFrame: Frame = {
            src: targetByte,
            dst: aliceByte,
            seq,
            flags: Flags.ACK | Flags.NACK,
            opcode: CoreOpcode.ACK,
            payload: new Uint8Array(0),
          };
          void injector.transmit(encodeFrame(ackNackFrame, { bitrateBps: FAST.bitrateBps }));
        }, FAST.drainMs + 2);
      },
    });
    assert.equal(result.delivered, false, 'ACK|NACK frame must not settle send()');
    assert.equal(ackEvents, 0, 'ACK|NACK frame must not emit ack event');
  } finally {
    await Promise.all([a.stop(), injector.stop()]);
  }
});

test('decodeFrame: rejects frames with non-zero reserved flag bits (0xf0)', () => {
  const bytes = encodeFrame({
    src: 10,
    dst: 20,
    seq: 1,
    flags: 0,
    opcode: OPCODE,
    payload: Uint8Array.of(0xab),
  });
  for (const bit of [0x10, 0x20, 0x40, 0x80, 0xf0]) {
    const tampered = bytes.slice();
    tampered[5] = bit;
    const end = tampered.length - CRC_BYTES;
    new DataView(tampered.buffer).setUint32(end, crc32(tampered, 0, end));
    const decoded = decodeFrame(tampered);
    assert.deepEqual(decoded, { ok: false, error: 'BadFlags' });
  }
});

test('ARQ: rejects ACK frames with Flags.ACK | Flags.BROADCAST', async () => {
  const bus = new LoopbackBus();
  const aliceByte = 10;
  const targetByte = 20;
  const a = new AcousticSocket({
    peerId: 'alice',
    peerByte: aliceByte,
    mode: 'loopback',
    loopback: { bus },
    ...FAST,
    maxRetries: 0,
    ackMarginMs: 30,
  });
  const injector = new LoopbackChannel({ bus });
  await injector.start(() => undefined);
  await a.start();

  let ackEvents = 0;
  a.on('ack', () => {
    ackEvents++;
  });

  try {
    const result = await a.send(targetByte, OPCODE, Uint8Array.of(0x77), {
      onTransmit: ({ seq }) => {
        setTimeout(() => {
          const ackBroadcastFrame: Frame = {
            src: targetByte,
            dst: aliceByte,
            seq,
            flags: Flags.ACK | Flags.BROADCAST,
            opcode: CoreOpcode.ACK,
            payload: new Uint8Array(0),
          };
          void injector.transmit(encodeFrame(ackBroadcastFrame, { bitrateBps: FAST.bitrateBps }));
        }, FAST.drainMs + 2);
      },
    });
    assert.equal(result.delivered, false, 'ACK|BROADCAST frame must not settle send()');
    assert.equal(ackEvents, 0, 'ACK|BROADCAST frame must not emit ack event');
  } finally {
    await Promise.all([a.stop(), injector.stop()]);
  }
});

test('ARQ: rejects malformed ACKs (wrong src, wrong seq, non-empty payload, wrong dst, or missing ACK flag)', async () => {
  const bus = new LoopbackBus();
  const aliceByte = 10;
  const targetByte = 20;
  const a = new AcousticSocket({
    peerId: 'alice',
    peerByte: aliceByte,
    mode: 'loopback',
    loopback: { bus },
    ...FAST,
    maxRetries: 0,
    ackMarginMs: 30,
  });
  const injector = new LoopbackChannel({ bus });
  await injector.start(() => undefined);
  await a.start();

  const nonEmptyAck = encodeFrame(
    { src: targetByte, dst: aliceByte, seq: 0, flags: Flags.ACK, opcode: CoreOpcode.ACK, payload: Uint8Array.of(0x42) },
    { bitrateBps: FAST.bitrateBps },
  );
  void nonEmptyAck;

  let nonEmptyAckEmitted = false;
  a.on('ack', (ev) => {
    if (ev.src === targetByte) {
      // Only a matching-seq ACK with non-empty payload would be a protocol violation here;
      // wrong-seq / wrong-src ACKs are still valid ACKs for other conversations, just not this send().
      nonEmptyAckEmitted = ev.seq === expectedSeq;
    }
  });
  let expectedSeq = -1;

  try {
    const result = await a.send(targetByte, OPCODE, Uint8Array.of(0x7f), {
      onTransmit: ({ seq }) => {
        expectedSeq = seq;
        setTimeout(() => {
          const malformed: Frame[] = [
            // Wrong src
            { src: targetByte + 1, dst: aliceByte, seq, flags: Flags.ACK, opcode: CoreOpcode.ACK, payload: new Uint8Array(0) },
            // Wrong seq
            { src: targetByte, dst: aliceByte, seq: (seq + 1) & 0xff, flags: Flags.ACK, opcode: CoreOpcode.ACK, payload: new Uint8Array(0) },
            // Non-empty payload
            { src: targetByte, dst: aliceByte, seq, flags: Flags.ACK, opcode: CoreOpcode.ACK, payload: Uint8Array.of(0x42) },
            // Wrong dst
            { src: targetByte, dst: aliceByte + 1, seq, flags: Flags.ACK, opcode: CoreOpcode.ACK, payload: new Uint8Array(0) },
            // Missing ACK flag
            { src: targetByte, dst: aliceByte, seq, flags: 0, opcode: CoreOpcode.ACK, payload: new Uint8Array(0) },
          ];
          for (const frame of malformed) {
            void injector.transmit(encodeFrame(frame, { bitrateBps: FAST.bitrateBps }));
          }
        }, FAST.drainMs + 2);
      },
    });
    assert.equal(result.delivered, false, 'malformed ACKs must not settle send()');
    assert.equal(nonEmptyAckEmitted, false, 'ACK with non-empty payload must be rejected');
  } finally {
    await Promise.all([a.stop(), injector.stop()]);
  }
});

test('decodeFrame: rejects frames with non-zero reserved flag bits (0xf0)', () => {
  const bytes = encodeFrame({
    src: 10,
    dst: 20,
    seq: 1,
    flags: 0,
    opcode: OPCODE,
    payload: Uint8Array.of(0xab),
  });
  for (const bit of [0x10, 0x20, 0x40, 0x80, 0xf0]) {
    const tampered = bytes.slice();
    tampered[5] = bit;
    const end = tampered.length - CRC_BYTES;
    new DataView(tampered.buffer).setUint32(end, crc32(tampered, 0, end));
    const decoded = decodeFrame(tampered);
    assert.deepEqual(decoded, { ok: false, error: 'BadFlags' });
  }
});

test('ARQ: rejects ACK frames with Flags.ACK | Flags.BROADCAST', async () => {
  const bus = new LoopbackBus();
  const aliceByte = 10;
  const targetByte = 20;
  const a = new AcousticSocket({
    peerId: 'alice',
    peerByte: aliceByte,
    mode: 'loopback',
    loopback: { bus },
    ...FAST,
    maxRetries: 0,
    ackMarginMs: 30,
  });
  const injector = new LoopbackChannel({ bus });
  await injector.start(() => undefined);
  await a.start();

  let ackEvents = 0;
  a.on('ack', () => {
    ackEvents++;
  });

  try {
    const result = await a.send(targetByte, OPCODE, Uint8Array.of(0x77), {
      onTransmit: ({ seq }) => {
        setTimeout(() => {
          const ackBroadcastFrame: Frame = {
            src: targetByte,
            dst: aliceByte,
            seq,
            flags: Flags.ACK | Flags.BROADCAST,
            opcode: CoreOpcode.ACK,
            payload: new Uint8Array(0),
          };
          void injector.transmit(encodeFrame(ackBroadcastFrame, { bitrateBps: FAST.bitrateBps }));
        }, FAST.drainMs + 2);
      },
    });
    assert.equal(result.delivered, false, 'ACK|BROADCAST frame must not settle send()');
    assert.equal(ackEvents, 0, 'ACK|BROADCAST frame must not emit ack event');
  } finally {
    await Promise.all([a.stop(), injector.stop()]);
  }
});

test('PBT: malformed ACKs with arbitrary wrong src, wrong seq, or non-empty payload never settle send()', async () => {
  await runProperty(
    SUITE,
    'Reject malformed ACKs',
    fc.asyncProperty(
      fc.integer({ min: 1, max: 254 }),
      fc.integer({ min: 1, max: 255 }),
      fc.uint8Array({ minLength: 1, maxLength: 16 }),
      async (srcDelta, seqDelta, nonEmptyPayload) => {
        const bus = new LoopbackBus();
        const aliceByte = 10;
        const targetByte = 20;
        const wrongSrc = ((targetByte - 1 + srcDelta) % 255) + 1;
        const finalWrongSrc = wrongSrc === aliceByte ? (wrongSrc % 255) + 1 : wrongSrc;

        const a = new AcousticSocket({
          peerId: 'alice',
          peerByte: aliceByte,
          mode: 'loopback',
          loopback: { bus },
          ...FAST,
          maxRetries: 0,
          ackMarginMs: 25,
        });
        const injector = new LoopbackChannel({ bus });
        await injector.start(() => undefined);
        await a.start();

        let expectedSeq = -1;
        let nonEmptyAckEmitted = false;
        a.on('ack', (ev) => {
          if (ev.src === targetByte && ev.seq === expectedSeq) {
            nonEmptyAckEmitted = true;
          }
        });

        try {
          const result = await a.send(targetByte, OPCODE, Uint8Array.of(0x01), {
            onTransmit: ({ seq }) => {
              expectedSeq = seq;
              setTimeout(() => {
                const wrongSeq = (seq + seqDelta) & 0xff;
                const badFrames: Frame[] = [
                  ...(finalWrongSrc !== targetByte
                    ? [{ src: finalWrongSrc, dst: aliceByte, seq, flags: Flags.ACK, opcode: CoreOpcode.ACK, payload: new Uint8Array(0) }]
                    : []),
                  { src: targetByte, dst: aliceByte, seq: wrongSeq, flags: Flags.ACK, opcode: CoreOpcode.ACK, payload: new Uint8Array(0) },
                  { src: targetByte, dst: aliceByte, seq, flags: Flags.ACK, opcode: CoreOpcode.ACK, payload: nonEmptyPayload },
                ];
                for (const frame of badFrames) {
                  void injector.transmit(encodeFrame(frame, { bitrateBps: FAST.bitrateBps }));
                }
              }, FAST.drainMs + 2);
            },
          });
          assert.equal(result.delivered, false);
          assert.equal(nonEmptyAckEmitted, false);
        } finally {
          await Promise.all([a.stop(), injector.stop()]);
        }
      },
    ),
    { numRuns: 20 },
  );
});
