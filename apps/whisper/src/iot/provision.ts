import { estimateAirtimeSeconds, frameBytesForPayload } from '@ghost-acoustics/core/airtime';
import { FRAME_OVERHEAD_BYTES } from '@ghost-acoustics/core/constants';
import {
  IOT_PROVISION_FIXED_BYTES,
  IOT_PROVISION_SETUPKEY_MAX_BYTES,
} from '@ghost-acoustics/schema-compiler/generated/serializers';

export const MAX_SETUP_KEY_BYTES = IOT_PROVISION_SETUPKEY_MAX_BYTES;
export const DEFAULT_DEVICE_ID = 0x1a2b;
export const DEFAULT_SETUP_KEY = 'ghost42';

/** The phone's wire address while provisioning. Sensor addresses are 1..253, so these never collide. */
export const PHONE_ADDRESS = 0xfe;

/**
 * Wire address a sensor listens on, derived from its 16-bit device ID. The header only has one
 * address byte, so two device IDs can share an address; the full ID inside the beacon decides
 * who actually accepts it.
 */
export function deviceAddress(deviceId: number): number {
  return (deviceId % 253) + 1;
}

export interface ProvisionCost {
  readonly keyBytes: number;
  readonly payloadBytes: number;
  readonly frameBytes: number;
  readonly airtimeSeconds: number;
}

export function provisionCost(keyBytes: number): ProvisionCost {
  const payloadBytes = IOT_PROVISION_FIXED_BYTES + keyBytes;
  const frameBytes = frameBytesForPayload(payloadBytes);
  return { keyBytes, payloadBytes, frameBytes, airtimeSeconds: estimateAirtimeSeconds(frameBytes) };
}

export const ACK_AIRTIME_SECONDS = estimateAirtimeSeconds(FRAME_OVERHEAD_BYTES);

/** Parses a hex device ID such as "0x1A2B" or "1a2b". Returns null unless it is 1..0xFFFF. */
export function parseDeviceId(input: string): number | null {
  const s = input.trim();
  if (!/^(0x)?[0-9a-f]{1,4}$/i.test(s)) return null;
  const value = Number.parseInt(s.replace(/^0x/i, ''), 16);
  return value >= 1 ? value : null;
}

export const hex16 = (n: number): string => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;
export const hex32 = (n: number): string => `0x${(n >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;

/** A fresh non-zero 32-bit network token from the browser's CSPRNG. */
export function randomToken(): number {
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] === 0);
  return buf[0]!;
}

/**
 * What the sensor checks before it stores a beacon and ACKs it. The CRC-32 was already checked
 * by the frame decoder. This is addressing and sanity, not authentication.
 */
export function beaconAcceptable(
  beacon: { readonly deviceId: number; readonly networkToken: number; readonly setupKey: Uint8Array },
  myDeviceId: number,
): { ok: boolean; reason: string } {
  if (beacon.deviceId !== myDeviceId) return { ok: false, reason: `beacon is for device ${hex16(beacon.deviceId)}, not ${hex16(myDeviceId)}` };
  if (beacon.networkToken === 0) return { ok: false, reason: 'network token is zero' };
  if (beacon.setupKey.length === 0) return { ok: false, reason: 'setup key is empty' };
  return { ok: true, reason: 'device ID matches, token present, key present' };
}
