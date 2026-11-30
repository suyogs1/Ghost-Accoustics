import { CRC_BYTES, FRAME_OVERHEAD_BYTES, HEADER_BYTES, MAX_AIRTIME_SECONDS, SINGLE_FRAME_MAX_BYTES } from '@ghost-acoustics/core/constants';
import { AirtimeCalculator } from './airtime';
import type { AirtimeReport } from './airtime';
import { computeLayout } from './bitpacker';
import { fieldBitWidth } from './schema';
import type { FieldSchema, MessageSchema } from './schema';

/** Airtime Intelligence Engine: explains where a message's airtime goes and how to shrink it. */

export interface FieldCost {
  readonly name: string;
  readonly type: string;
  readonly bits: number;
  readonly bytes: number;
  readonly airtimeSeconds: number;
  /** Share of the payload (0..100). */
  readonly percentOfPayload: number;
  /** Share of the whole frame, i.e. of the channel airtime (0..100). */
  readonly percentOfFrame: number;
}

export interface AirtimeBreakdown {
  readonly framing: { readonly bytes: number; readonly seconds: number };
  readonly payload: { readonly bytes: number; readonly seconds: number; readonly dataBits: number; readonly paddingBits: number };
  readonly crc: { readonly bytes: number; readonly seconds: number };
  readonly total: { readonly bytes: number; readonly seconds: number };
}

export type Severity = 'error' | 'warn' | 'info';

export interface Recommendation {
  readonly severity: Severity;
  readonly rule: string;
  readonly field?: string;
  readonly message: string;
  /** Wire bytes saved if applied. 0 when the saving depends on information only the designer has. */
  readonly savingsBytes: number;
  readonly savingsSeconds: number;
}

export interface SchemaAnalysis {
  readonly name: string;
  readonly opcode: number;
  readonly variableLength: boolean;
  readonly bitrateBps: number;
  readonly fields: readonly FieldCost[];
  readonly breakdown: AirtimeBreakdown;
  readonly budget: AirtimeReport;
  readonly recommendations: readonly Recommendation[];
}

// ---- heuristics --------------------------------------------------------------

const ID_NAME = /(^|[a-z0-9])(Id|ID)$|^id$/;
const PERCENT_NAME = /(pct|percent|percentage|battery|level|volume|progress)$/i;
const TIME_NAME = /(ms|millis|delay|duration|hold|interval|timeout)$/i;
const ENUM_NAME = /(state|mode|type|kind|severity|status|phase|zone|channel)$/i;
/** Spare payload bits worth mentioning (a whole free byte or close). */
const PADDING_NOTICE_BITS = 4;
const NEAR_BUDGET_FRACTION = 0.75;

const fmtBytes = (bytes: number): string => `${bytes.toFixed(1)}B`;
/** Seconds with 2 decimals, or 3 when the third matters: 1.00, 0.25, 0.875, 2.375. */
const fmtSec = (seconds: number): string => {
  const s = seconds.toFixed(3);
  return s.endsWith('0') ? s.slice(0, -1) : s;
};

/** Savings text in the form shown to designers, e.g. "saves 2.0B (0.25s airtime)". */
export function savingsText(bytes: number, bitrateBps: number): string {
  return `saves ${fmtBytes(bytes)} (${fmtSec((bytes * 8) / bitrateBps)}s airtime)`;
}

function rec(
  calc: AirtimeCalculator,
  severity: Severity,
  rule: string,
  message: (savings: string) => string,
  savingsBytes: number,
  field?: string,
): Recommendation {
  const seconds = (savingsBytes * 8) / calc.bitrateBps;
  return {
    severity,
    rule,
    ...(field !== undefined ? { field } : {}),
    message: message(savingsBytes > 0 ? savingsText(savingsBytes, calc.bitrateBps) : ''),
    savingsBytes,
    savingsSeconds: seconds,
  };
}

function fieldRecommendations(field: FieldSchema, calc: AirtimeCalculator): Recommendation[] {
  const out: Recommendation[] = [];
  const name = field.name;

  switch (field.type) {
    case 'uint32': {
      if (ID_NAME.test(name)) {
        out.push(
          rec(calc, 'warn', 'id-width', (s) => `${name}: uint32 used for an ID. uint16 ${s} and still covers 65,536 distinct IDs.`, 2, name),
        );
      } else {
        out.push(
          rec(
            calc,
            'warn',
            'wide-int',
            (s) => `${name}: uint32 is 4 bytes. If the value fits in 16 bits use uint16 (${s}); if its range is known use quantizedInt with explicit min, max and bits.`,
            2,
            name,
          ),
        );
      }
      break;
    }
    case 'uint16': {
      if (PERCENT_NAME.test(name)) {
        out.push(
          rec(
            calc,
            'info',
            'quantize-percent',
            (s) => `${name}: a 0-100 value needs 7 bits. Use uint with bits=7 (or quantizedInt min 0, max 100, bits 7): ${s} before padding.`,
            9 / 8,
            name,
          ),
        );
      } else if (TIME_NAME.test(name)) {
        out.push(
          rec(
            calc,
            'info',
            'quantize-time',
            (s) => `${name}: timing rarely needs 1 ms resolution. quantizedInt min 0, max 2550, bits 8 gives 10 ms steps and ${s}.`,
            1,
            name,
          ),
        );
      } else if (!ID_NAME.test(name)) {
        out.push(
          rec(
            calc,
            'info',
            'quantize-int',
            () => `${name}: uint16 is unquantized. If its real range is smaller, declare it with quantizedInt (min, max, bits): every bit removed saves 0.125B (0.0156s airtime).`,
            0,
            name,
          ),
        );
      }
      break;
    }
    case 'uint8': {
      if (PERCENT_NAME.test(name)) {
        out.push(
          rec(
            calc,
            'info',
            'quantize-percent',
            (s) => `${name}: a 0-100 value needs 7 bits. Use uint with bits=7: ${s} before padding.`,
            1 / 8,
            name,
          ),
        );
      } else if (ENUM_NAME.test(name)) {
        out.push(
          rec(
            calc,
            'info',
            'enum-width',
            (s) => `${name}: if it has 16 or fewer values, uint with bits=4 ${s} before padding.`,
            0.5,
            name,
          ),
        );
      }
      break;
    }
    case 'bytes': {
      const perByte = 8 / calc.bitrateBps;
      out.push(
        rec(
          calc,
          field.maxLength >= 8 ? 'warn' : 'info',
          'bytes-cost',
          () =>
            `${name}: bytes up to ${field.maxLength} are budgeted at the maximum (${(field.maxLength * perByte).toFixed(3)}s) and every byte costs ${perByte.toFixed(3)}s. Prefer a quantizedInt or an enum code over free-form bytes, and keep maxLength as small as real messages allow.`,
          0,
          name,
        ),
      );
      break;
    }
    case 'quantizedInt': {
      if (field.bits >= 16) {
        out.push(
          rec(
            calc,
            'info',
            'quantize-bits',
            () => `${name}: ${field.bits}-bit quantization over [${field.min}, ${field.max}]. Check the resolution you need: each bit removed saves 0.125B (0.0156s airtime).`,
            0,
            name,
          ),
        );
      }
      break;
    }
    default:
      break;
  }
  return out;
}

/** Analyzes one schema at a given bitrate. Pure: no I/O. */
export function analyzeSchema(schema: MessageSchema, calculator: AirtimeCalculator = new AirtimeCalculator()): SchemaAnalysis {
  const layout = computeLayout(schema);
  const budget = calculator.analyze(layout.payloadBits);
  const bps = calculator.bitrateBps;
  const secondsPerByte = 8 / bps;

  const fields: FieldCost[] = schema.fields.map((f) => {
    const bits = fieldBitWidth(f);
    const bytes = bits / 8;
    return {
      name: f.name,
      type: f.type === 'bytes' ? `bytes<=${f.maxLength}` : f.type,
      bits,
      bytes,
      airtimeSeconds: bytes * secondsPerByte,
      percentOfPayload: layout.payloadBits === 0 ? 0 : (bits / layout.payloadBits) * 100,
      percentOfFrame: (bytes / budget.frameBytes) * 100,
    };
  });

  const paddingBits = budget.payloadBytes * 8 - layout.payloadBits;
  const breakdown: AirtimeBreakdown = {
    framing: { bytes: HEADER_BYTES, seconds: HEADER_BYTES * secondsPerByte },
    payload: {
      bytes: budget.payloadBytes,
      seconds: budget.payloadBytes * secondsPerByte,
      dataBits: layout.payloadBits,
      paddingBits,
    },
    crc: { bytes: CRC_BYTES, seconds: CRC_BYTES * secondsPerByte },
    total: { bytes: budget.frameBytes, seconds: budget.airtimeSeconds },
  };

  const recommendations: Recommendation[] = [];

  // Hard problems first.
  if (!budget.ok) {
    const overBytes = Math.max(1, budget.frameBytes - SINGLE_FRAME_MAX_BYTES);
    recommendations.push(
      rec(
        calculator,
        'error',
        'over-budget',
        () =>
          `Over budget: ${budget.violations.join('; ')}. Remove at least ${overBytes} byte${overBytes === 1 ? '' : 's'} (${(overBytes * secondsPerByte).toFixed(3)}s) to fit one frame, or split the message.`,
        0,
      ),
    );
  } else if (budget.airtimeSeconds >= MAX_AIRTIME_SECONDS * NEAR_BUDGET_FRACTION) {
    recommendations.push(
      rec(
        calculator,
        'warn',
        'near-budget',
        () =>
          `Uses ${Math.round((budget.airtimeSeconds / MAX_AIRTIME_SECONDS) * 100)}% of the ${MAX_AIRTIME_SECONDS.toFixed(1)}s budget. A unicast round trip adds a ${FRAME_OVERHEAD_BYTES}-byte ACK (${(FRAME_OVERHEAD_BYTES * secondsPerByte).toFixed(2)}s).`,
        0,
      ),
    );
  }

  for (const field of schema.fields) recommendations.push(...fieldRecommendations(field, calculator));

  if (paddingBits >= PADDING_NOTICE_BITS) {
    recommendations.push(
      rec(
        calculator,
        'info',
        'free-bits',
        () => `${paddingBits} padding bits are already paid for in the last byte. Fields of up to ${paddingBits} bits (flags, small enums) can be added at no airtime cost.`,
        0,
      ),
    );
  }

  const variableLength = layout.variable !== null;
  if (variableLength) {
    recommendations.push(
      rec(
        calculator,
        'info',
        'variable-length',
        () => `Airtime is reported for the maximum payload; shorter messages are cheaper because the length rides in the frame.`,
        0,
      ),
    );
  }

  return {
    name: schema.name,
    opcode: schema.opcode,
    variableLength,
    bitrateBps: bps,
    fields,
    breakdown,
    budget,
    recommendations,
  };
}

// ---- text rendering ----------------------------------------------------------

const pad = (s: string, n: number): string => s.padEnd(n);
const padL = (s: string, n: number): string => s.padStart(n);

/** Human-readable report for the terminal. */
export function formatAnalysis(a: SchemaAnalysis): string {
  const b = a.breakdown;
  const op = `0x${a.opcode.toString(16).toUpperCase().padStart(2, '0')}`;
  const lines: string[] = [];

  lines.push(
    `${a.name} (${op})  ${a.variableLength ? 'payload up to ' : 'payload '}${b.payload.bytes} B, frame ${b.total.bytes} B, ${b.total.seconds.toFixed(3)} s at ${a.bitrateBps} bps`,
  );
  lines.push('');
  lines.push('Field breakdown');
  const nameWidth = Math.max(5, ...a.fields.map((f) => f.name.length));
  const typeWidth = Math.max(4, ...a.fields.map((f) => f.type.length));
  lines.push(
    `  ${pad('field', nameWidth)}  ${pad('type', typeWidth)}  ${padL('bits', 4)}  ${padL('bytes', 6)}  ${padL('%payload', 8)}  ${padL('%frame', 7)}  ${padL('airtime', 9)}`,
  );
  for (const f of a.fields) {
    lines.push(
      `  ${pad(f.name, nameWidth)}  ${pad(f.type, typeWidth)}  ${padL(String(f.bits), 4)}  ${padL(f.bytes.toFixed(2), 6)}  ${padL(f.percentOfPayload.toFixed(1) + '%', 8)}  ${padL(f.percentOfFrame.toFixed(1) + '%', 7)}  ${padL(f.airtimeSeconds.toFixed(3) + ' s', 9)}`,
    );
  }

  lines.push('');
  lines.push(`Airtime breakdown (${a.bitrateBps} bps baseline)`);
  lines.push(`  Framing Overhead:        ${pad(String(b.framing.bytes) + ' bytes', 9)} ${fmtSec(b.framing.seconds)}s`);
  lines.push(
    `  Payload Cost:            ${pad(String(b.payload.bytes) + ' bytes', 9)} ${fmtSec(b.payload.seconds)}s` +
      `  (${b.payload.dataBits} data bits${b.payload.paddingBits > 0 ? ` + ${b.payload.paddingBits} padding` : ''}${a.variableLength ? ', at maximum length' : ''})`,
  );
  lines.push(`  CRC-32 Integrity:        ${pad(String(b.crc.bytes) + ' bytes', 9)} ${fmtSec(b.crc.seconds)}s`);
  lines.push(`  Total Channel Airtime:   ${pad(String(b.total.bytes) + ' bytes', 9)} ${fmtSec(b.total.seconds)}s`);

  lines.push('');
  lines.push('Recommendations');
  if (a.recommendations.length === 0) {
    lines.push('  none: every field is already tight.');
  } else {
    for (const r of a.recommendations) lines.push(`  [${r.severity.toUpperCase().padEnd(5)}] ${r.message}`);
  }
  return lines.join('\n');
}
