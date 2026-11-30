import { useCallback, useState } from 'react';

export interface Zone {
  readonly index: number;
  readonly number: number;
  readonly short: string;
  readonly label: string;
}

/** Three seating zones, left to right. A phone's zone index sets how long it waits before flashing. */
export const ZONES: readonly Zone[] = [
  { index: 0, number: 1, short: 'Left', label: 'Zone 1 (Left)' },
  { index: 1, number: 2, short: 'Center', label: 'Zone 2 (Center)' },
  { index: 2, number: 3, short: 'Right', label: 'Zone 3 (Right)' },
];

const STORAGE_KEY = 'venue-sync.zone';

function readStoredZone(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const value = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isInteger(value) && value >= 0 && value < ZONES.length ? value : 0;
  } catch {
    return 0; // storage blocked (private mode): default to Zone 1
  }
}

/** Zone index (0-based) persisted in localStorage; defaults to Zone 1. */
export function useStoredZone(): readonly [number, (index: number) => void] {
  const [zone, setZoneState] = useState<number>(readStoredZone);
  const setZone = useCallback((index: number) => {
    setZoneState(index);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(index));
    } catch {
      // Not persisted; the choice still applies for this session.
    }
  }, []);
  return [zone, setZone];
}
