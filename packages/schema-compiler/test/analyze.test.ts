import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fc from 'fast-check';
import { runProperty } from '@ghost-acoustics/core/test-utils/pbt';
import { analyzeSchema, formatAnalysis, parseMessageSchema } from '../src/index';

const SUITE = 'schema-compiler';

test('analyzer: a uint32 ID is told to use uint16 and the exact saving is quoted', () => {
  const schema = parseMessageSchema(
    { name: 'DEMO', opcode: 0x50, fields: [{ name: 'userId', type: 'uint32' }, { name: 'flag', type: 'boolean' }] },
    'inline',
  );
  const analysis = analyzeSchema(schema);
  const idRec = analysis.recommendations.find((r) => r.rule === 'id-width');
  assert.ok(idRec, 'expected an id-width recommendation');
  assert.equal(idRec.savingsBytes, 2);
  assert.ok(idRec.message.includes('uint16 saves 2.0B (0.25s airtime)'), idRec.message);
});

test('analyzer: breakdown matches the spec example (8 B / 1.00 s framing, 4 B / 0.50 s CRC)', () => {
  const schema = parseMessageSchema(
    {
      name: 'WAVE_LIKE',
      opcode: 0x51,
      fields: [
        { name: 'cueId', type: 'uint16' },
        { name: 'color', type: 'uint8' },
        { name: 'stepMs', type: 'uint16' },
        { name: 'holdMs', type: 'uint16' },
      ],
    },
    'inline',
  );
  const { breakdown } = analyzeSchema(schema);
  assert.deepEqual(breakdown.framing, { bytes: 8, seconds: 1 });
  assert.deepEqual(breakdown.crc, { bytes: 4, seconds: 0.5 });
  assert.equal(breakdown.payload.bytes, 7);
  assert.equal(breakdown.total.bytes, 19);
  assert.equal(breakdown.total.seconds, 2.375);
  const text = formatAnalysis(analyzeSchema(schema));
  assert.match(text, /Framing Overhead:\s+8 bytes\s+1\.00s/);
  assert.match(text, /CRC-32 Integrity:\s+4 bytes\s+0\.50s/);
  assert.match(text, /Total Channel Airtime:\s+19 bytes\s+2\.375s/);
});

test('analyzer: unquantized timing fields get quantization bounds', () => {
  const schema = parseMessageSchema(
    { name: 'TIMED', opcode: 0x52, fields: [{ name: 'delayMs', type: 'uint16' }] },
    'inline',
  );
  const rec = analyzeSchema(schema).recommendations.find((r) => r.rule === 'quantize-time');
  assert.ok(rec);
  assert.match(rec.message, /quantizedInt min 0, max 2550, bits 8/);
});

const fieldArb = fc.constantFrom('uint8', 'uint16', 'uint32', 'boolean').map((type) => ({ type }));

test('PBT: analyzer accounting always adds up to the compiled airtime', async () => {
  await runProperty(
    SUITE,
    'analyzer breakdown consistency',
    fc.property(fc.array(fieldArb, { maxLength: 30 }), (fields) => {
      const schema = parseMessageSchema(
        { name: 'RANDOM_MSG', opcode: 0x60, fields: fields.map((f, i) => ({ name: `f${i}`, ...f })) },
        'generated',
      );
      const a = analyzeSchema(schema);
      const { framing, payload, crc, total } = a.breakdown;

      assert.ok(Math.abs(framing.seconds + payload.seconds + crc.seconds - total.seconds) < 1e-9);
      assert.equal(framing.bytes + payload.bytes + crc.bytes, total.bytes);
      assert.equal(a.fields.reduce((n, f) => n + f.bits, 0), payload.dataBits);
      assert.equal(payload.dataBits + payload.paddingBits, payload.bytes * 8);
      if (payload.dataBits > 0) {
        const sum = a.fields.reduce((n, f) => n + f.percentOfPayload, 0);
        assert.ok(Math.abs(sum - 100) < 1e-6);
      }
      // Every recommendation that claims a saving must claim a positive, finite one.
      for (const r of a.recommendations) {
        assert.ok(Number.isFinite(r.savingsBytes) && r.savingsBytes >= 0);
        assert.ok(Math.abs(r.savingsSeconds - (r.savingsBytes * 8) / a.bitrateBps) < 1e-9);
      }
    }),
  );
});
