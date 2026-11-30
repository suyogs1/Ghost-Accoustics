import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fc from 'fast-check';
import { estimateAirtimeSeconds } from '@ghost-acoustics/core/airtime';
import { decodeFrame, encodeFrame } from '@ghost-acoustics/core/frame';
import { runProperty } from '@ghost-acoustics/core/test-utils/pbt';
import {
  IOT_PROVISION_PAYLOAD_BYTES,
  IOT_PROVISION_SETUPKEY_MAX_BYTES,
  LYRIC_SYNC_PAYLOAD_BYTES,
  packIotProvision,
  packLyricSync,
  unpackIotProvision,
  unpackLyricSync,
} from '../generated/serializers';
import type { IotProvision, LyricSync } from '../generated/types';

const SUITE = 'schema-compiler';

const lyricArb: fc.Arbitrary<LyricSync> = fc.record({
  songId: fc.integer({ min: 0, max: 255 }),
  stanzaIdx: fc.integer({ min: 0, max: 255 }),
  lineIdx: fc.integer({ min: 0, max: 255 }),
});

const provisionArb: fc.Arbitrary<IotProvision> = fc.record({
  deviceId: fc.integer({ min: 0, max: 0xffff }),
  networkToken: fc.integer({ min: 0, max: 0xffffffff }),
  setupKey: fc.uint8Array({ maxLength: IOT_PROVISION_SETUPKEY_MAX_BYTES }),
});

test('PBT: LYRIC_SYNC round-trips and is always a 15-byte, 1.875 s frame', async () => {
  await runProperty(
    SUITE,
    'LYRIC_SYNC round-trip and budget',
    fc.property(lyricArb, (cue) => {
      const payload = new Uint8Array(LYRIC_SYNC_PAYLOAD_BYTES);
      assert.equal(packLyricSync(cue, payload), 3);
      const back = unpackLyricSync(payload, { songId: 0, stanzaIdx: 0, lineIdx: 0 });
      assert.deepEqual({ ...back }, { ...cue });

      const frame = encodeFrame({ src: 1, dst: 0, seq: 0, flags: 4, opcode: 0x13, payload });
      assert.equal(frame.length, 15);
      assert.equal(estimateAirtimeSeconds(frame.length), 1.875);
    }),
  );
});

test('PBT: IOT_PROVISION round-trips for every key length and stays within 14 B / 26 B / 3.25 s', async () => {
  await runProperty(
    SUITE,
    'IOT_PROVISION round-trip and budget',
    fc.property(provisionArb, (beacon) => {
      const buf = new Uint8Array(IOT_PROVISION_PAYLOAD_BYTES);
      const written = packIotProvision(beacon, buf);
      assert.equal(written, 6 + beacon.setupKey.length);

      const back = unpackIotProvision(buf, { deviceId: 0, networkToken: 0, setupKey: new Uint8Array(0) }, 0, written);
      assert.equal(back.deviceId, beacon.deviceId);
      assert.equal(back.networkToken, beacon.networkToken);
      assert.deepEqual([...back.setupKey], [...beacon.setupKey]);

      const frame = encodeFrame({ src: 0xfe, dst: 0x7a, seq: 1, flags: 0, opcode: 0x21, payload: buf.slice(0, written) });
      assert.ok(frame.length <= 26);
      assert.ok(estimateAirtimeSeconds(frame.length) <= 3.25);
      assert.ok(decodeFrame(frame).ok);
    }),
  );
});

test('IOT_PROVISION: a setup key over 8 bytes is refused', () => {
  const tooLong: IotProvision = { deviceId: 1, networkToken: 1, setupKey: new Uint8Array(IOT_PROVISION_SETUPKEY_MAX_BYTES + 1) };
  assert.throws(() => packIotProvision(tooLong, new Uint8Array(32)), /exceeds the maximum/);
});
