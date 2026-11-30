import { useState } from 'react';
import type { SensorNode } from '../hooks/useSensorNode';
import { deviceAddress, hex16, hex32, parseDeviceId } from '../iot/provision';

interface Props {
  readonly node: SensorNode;
  readonly loopback: boolean;
  /** The ID printed on this device. */
  readonly deviceId: number;
  readonly onDeviceId: (id: number) => void;
  /** Round trip measured by the phone, when both ends are in this tab. */
  readonly phoneRttMs: number | null;
}

function Led({ led }: { readonly led: SensorNode['led'] }) {
  const provisioned = led === 'provisioned';
  return (
    <div className="led-row" role="status" aria-live="polite">
      <span className={`led ${provisioned ? 'led-green' : 'led-red'}`} aria-hidden="true" />
      <div>
        <p className="led-label">Status LED</p>
        <p className={`led-text ${provisioned ? 'is-ok' : 'is-wait'}`}>{provisioned ? 'Provisioned & Connected' : 'Awaiting Proximity Setup'}</p>
      </div>
    </div>
  );
}

/** Role B: a mock screenless device. All it has is an LED, a speaker grille and a microphone. */
export function SensorDevicePane({ node, loopback, deviceId, onDeviceId, phoneRttMs }: Props) {
  const [idDraft, setIdDraft] = useState<string | null>(null);
  const idInvalid = idDraft !== null && parseDeviceId(idDraft) === null;
  const ready = node.status === 'ready';
  const rec = node.record;

  const signal =
    rec === null
      ? '-'
      : rec.peakDb !== null
        ? `${rec.peakDb.toFixed(1)} dBFS peak${rec.snrDb !== null ? `, SNR ${rec.snrDb.toFixed(1)} dB` : ''}`
        : loopback
          ? 'digital (loopback)'
          : 'n/a';

  return (
    <section className="pane" aria-label="Headless sensor node">
      <header className="pane-head">
        <h2 className="pane-title">Role B: Headless sensor node</h2>
        <span className={`chip ${ready ? 'chip-ok' : ''}`}>{ready ? 'radio on' : node.status === 'starting' ? 'starting...' : 'radio off'}</span>
      </header>

      <div className="device" aria-label="Mock IoT device">
        <div className="device-body">
          <div className="device-top">
            <span className="device-brand">GHOST NODE</span>
            <span className="device-label">ID {hex16(deviceId)}</span>
          </div>
          <Led led={node.led} />
          <div className="device-grille" aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => (
              <span key={i} />
            ))}
          </div>
        </div>
        <p className="hint">No screen, no buttons: the only way in is a sound.</p>
      </div>

      <div className="card config">
        <h3 className="card-title">Device setup</h3>
        <div className="field">
          <label htmlFor="sensor-device-id">Device ID (the label on the box)</label>
          <input
            id="sensor-device-id"
            className={`id-input ${idInvalid ? 'is-invalid' : ''}`}
            value={idDraft ?? hex16(deviceId)}
            readOnly={loopback}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={idInvalid}
            onChange={(e) => {
              setIdDraft(e.target.value);
              const parsed = parseDeviceId(e.target.value);
              if (parsed !== null) onDeviceId(parsed);
            }}
            onBlur={() => setIdDraft(null)}
          />
          <span className="hint">
            listens on wire address 0x{deviceAddress(deviceId).toString(16).toUpperCase().padStart(2, '0')}
            {loopback ? ' (change it on the phone to see a refusal)' : ''}
          </span>
        </div>
        {!loopback && !ready && (
          <button type="button" className="btn btn-primary btn-wide" disabled={node.status === 'starting'} onClick={() => void node.start()}>
            {node.status === 'starting' ? 'Starting...' : 'Power on (speaker + microphone)'}
          </button>
        )}
        {node.error && (
          <p className="alert alert-error" role="alert">
            {node.error}
          </p>
        )}
        {node.warning && <p className="alert alert-warn">{node.warning}</p>}
        <button type="button" className="btn btn-wide" onClick={node.reset} disabled={node.led === 'awaiting' && rec === null}>
          Factory reset
        </button>
      </div>

      <section className="card telemetry" aria-label="Sensor telemetry">
        <h3 className="card-title">Telemetry: Stop-and-Wait</h3>
        <dl className="metrics">
          <div>
            <dt>RTT</dt>
            <dd>
              {phoneRttMs !== null ? `${Math.round(phoneRttMs)} ms` : '-'}
              <small>{phoneRttMs !== null ? 'beacon to ACK, measured by the phone' : 'the phone measures this'}</small>
            </dd>
          </div>
          <div>
            <dt>Signal</dt>
            <dd>
              {signal}
              <small>of the beacon</small>
            </dd>
          </div>
          <div>
            <dt>Token verified</dt>
            <dd className={rec?.tokenVerified ? 'is-ok' : undefined}>
              {rec === null ? '-' : rec.tokenVerified ? 'YES' : 'NO'}
              <small>{rec === null ? 'no beacon yet' : `CRC-32 OK, ${hex32(rec.networkToken)}`}</small>
            </dd>
          </div>
          <div>
            <dt>ACK reply</dt>
            <dd>
              {rec?.ackTurnaroundMs != null ? `${rec.ackTurnaroundMs} ms` : '-'}
              <small>decode to end of chirp</small>
            </dd>
          </div>
        </dl>
        <p className="muted telemetry-foot">
          Link {node.linkState}
          {node.rejected > 0 && `, ${node.rejected} beacon${node.rejected === 1 ? '' : 's'} refused`}
        </p>
      </section>

      <section className="card">
        <h3 className="card-title">Device console</h3>
        <pre className="console" aria-label="Device console output">
          {node.log.join('\n')}
        </pre>
      </section>
    </section>
  );
}
