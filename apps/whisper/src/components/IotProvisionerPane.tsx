import { useState } from 'react';
import type { FormEvent } from 'react';
import { useFrameClock } from '../hooks/useFrameClock';
import type { Provisioner } from '../hooks/useProvisioner';
import { ACK_AIRTIME_SECONDS, MAX_SETUP_KEY_BYTES, deviceAddress, hex16, hex32, parseDeviceId, provisionCost } from '../iot/provision';
import { clampToBytes, encodeText } from '../whisper/text';

interface Props {
  readonly node: Provisioner;
  readonly loopback: boolean;
  /** Device ID typed into the phone. */
  readonly deviceId: number;
  readonly onDeviceId: (id: number) => void;
}

function BeaconMeter({ node }: { readonly node: Provisioner }) {
  const a = node.attempt;
  const airtime = a?.phase === 'transmitting';
  const now = useFrameClock(airtime);
  if (!a || (a.phase !== 'transmitting' && a.phase !== 'awaiting-ack')) return null;
  const elapsed = airtime && a.txStartedAt !== null ? Math.max(0, (now - a.txStartedAt) / 1000) : a.estimatedSeconds;
  const fraction = airtime ? Math.min(0.99, a.estimatedSeconds > 0 ? elapsed / a.estimatedSeconds : 0) : 1;
  const remaining = Math.max(0, a.estimatedSeconds - elapsed);
  return (
    <div className="meter">
      <div className="progress" role="progressbar" aria-label="Beacon airtime" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
        <div className={`progress-fill ${airtime ? '' : 'is-waiting'}`} style={{ width: `${fraction * 100}%` }} />
      </div>
      <span className="meter-text">
        {airtime ? (remaining > 0 ? `beacon on air, ${remaining.toFixed(1)} s left` : 'beacon on air, finishing') : 'listening for the device chirp'}
        {` (try ${a.attempt}/${a.maxAttempts})`}
      </span>
    </div>
  );
}

const PHASE_LABEL = {
  idle: 'IDLE',
  queued: 'QUEUED',
  transmitting: 'TRANSMITTING',
  'awaiting-ack': 'AWAITING ACK',
  provisioned: 'DEVICE ACKNOWLEDGED',
  failed: 'NO ACKNOWLEDGEMENT',
} as const;

/** Role A: the phone. Type the device ID and a setup key, then send the beacon. */
export function IotProvisionerPane({ node, loopback, deviceId, onDeviceId }: Props) {
  const [idDraft, setIdDraft] = useState<string | null>(null);
  const [key, setKey] = useState('ghost42');
  const ready = node.status === 'ready';
  const a = node.attempt;
  const busy = a !== null && (a.phase === 'queued' || a.phase === 'transmitting' || a.phase === 'awaiting-ack');
  const idInvalid = idDraft !== null && parseDeviceId(idDraft) === null;

  const keyBytes = encodeText(key).length;
  const cost = provisionCost(keyBytes);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!ready || busy || key.trim() === '') return;
    node.provision({ deviceId, setupKey: key });
  };

  return (
    <section className="pane" aria-label="Provisioner">
      <header className="pane-head">
        <h2 className="pane-title">Role A: Provisioner (phone)</h2>
        <span className={`chip ${ready ? 'chip-ok' : ''}`}>{ready ? 'radio on' : node.status === 'starting' ? 'starting...' : 'radio off'}</span>
      </header>

      <form className="card config" onSubmit={submit}>
        <h3 className="card-title">Provisioning beacon</h3>
        <div className="config-fields">
          <div className="field">
            <label htmlFor="iot-device-id">Device ID</label>
            <input
              id="iot-device-id"
              className={`id-input ${idInvalid ? 'is-invalid' : ''}`}
              value={idDraft ?? hex16(deviceId)}
              inputMode="text"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={idInvalid}
              aria-describedby="iot-device-id-hint"
              onChange={(e) => {
                setIdDraft(e.target.value);
                const parsed = parseDeviceId(e.target.value);
                if (parsed !== null) onDeviceId(parsed);
              }}
              onBlur={() => setIdDraft(null)}
            />
            <span id="iot-device-id-hint" className="hint">
              {idInvalid ? 'Hex 0x0001 to 0xFFFF' : 'printed on the device label'}
            </span>
          </div>
          <div className="field">
            <label htmlFor="iot-setup-key">Setup Key</label>
            <input
              id="iot-setup-key"
              className="id-input"
              value={key}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setKey(clampToBytes(e.target.value, MAX_SETUP_KEY_BYTES))}
            />
            <span className="hint">
              {keyBytes}/{MAX_SETUP_KEY_BYTES} B
            </span>
          </div>
        </div>

        <p className="composer-cost">
          <strong>{cost.frameBytes} B frame</strong> ≈ {cost.airtimeSeconds.toFixed(2)} s airtime
          <span className="muted"> + {ACK_AIRTIME_SECONDS.toFixed(1)} s for the device's ACK</span>
        </p>

        {!loopback && !ready && (
          <button type="button" className="btn btn-primary btn-wide" disabled={node.status === 'starting'} onClick={() => void node.start()}>
            {node.status === 'starting' ? 'Starting...' : 'Start radio (speaker + microphone)'}
          </button>
        )}
        <button type="submit" className="btn btn-primary btn-wide" disabled={!ready || busy || key.trim() === ''}>
          Transmit Provisioning Beacon
        </button>

        <p className="alert alert-warn">
          The beacon is not encrypted. Anyone within earshot (or with a microphone) can read the setup key. Use it for demos and
          low-risk setup codes, not real credentials.
        </p>
        {node.error && (
          <p className="alert alert-error" role="alert">
            {node.error}
          </p>
        )}
        {node.warning && <p className="alert alert-warn">{node.warning}</p>}
      </form>

      <section className="card" aria-live="polite">
        <h3 className="card-title">Last beacon</h3>
        {!a ? (
          <p className="muted">Nothing sent yet.</p>
        ) : (
          <>
            <p className={`status status-${a.phase === 'provisioned' ? 'delivered' : a.phase === 'failed' ? 'failed' : a.phase === 'queued' ? 'queued' : 'transmitting'}`}>
              {PHASE_LABEL[a.phase]}
            </p>
            <BeaconMeter node={node} />
            <dl className="kv iot-kv">
              <dt>To</dt>
              <dd>
                {hex16(a.deviceId)} (wire address 0x{deviceAddress(a.deviceId).toString(16).toUpperCase().padStart(2, '0')})
              </dd>
              <dt>Network token</dt>
              <dd>{hex32(a.networkToken)} (random, new for every beacon)</dd>
              <dt>Setup key</dt>
              <dd>{a.setupKey}</dd>
              <dt>Frame</dt>
              <dd>
                {a.frameBytes} B, est {a.estimatedSeconds.toFixed(2)} s
              </dd>
              {a.phase === 'provisioned' && (
                <>
                  <dt>RTT</dt>
                  <dd>
                    {a.rttMs === null ? '-' : `${Math.round(a.rttMs)} ms`}
                    {a.attempts > 1 ? `, after ${a.attempts - 1} retr${a.attempts === 2 ? 'y' : 'ies'}` : ''}
                  </dd>
                </>
              )}
            </dl>
            {a.phase === 'failed' && (
              <p className="alert alert-error" role="alert">
                No ACK after {a.attempts} tries. The device may be out of earshot, or it refused the beacon (wrong Device ID, empty key
                or token).
              </p>
            )}
          </>
        )}
      </section>
    </section>
  );
}
