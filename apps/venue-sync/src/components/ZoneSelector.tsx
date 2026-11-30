import { ZONES } from '../wave/zones';

interface Props {
  readonly zone: number;
  readonly onChange: (index: number) => void;
}

/** Pill bar that tells this phone where it sits. Zone 1 flashes first, Zone 3 last. */
export function ZoneSelector({ zone, onChange }: Props) {
  return (
    <div className="zones" role="group" aria-label="Your seating zone">
      {ZONES.map((z) => (
        <button
          key={z.index}
          type="button"
          className="zone-pill"
          aria-pressed={zone === z.index}
          onClick={() => onChange(z.index)}
        >
          {z.label}
        </button>
      ))}
    </div>
  );
}
