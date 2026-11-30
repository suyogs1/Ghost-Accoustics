import { useMemo, useState } from 'react';
import { LoopbackBus } from '@ghost-acoustics/core';
import { DEFAULT_PROFILE } from '@ghost-acoustics/core/profile';
import type { AcousticProfile } from '@ghost-acoustics/core/profile';
import { IotProvisionerPane } from './components/IotProvisionerPane';
import { NodePane } from './components/NodePane';
import { ProfileSelector } from './components/ProfileSelector';
import { SensorDevicePane } from './components/SensorDevicePane';
import { SimulatedSpectrum } from './components/spectrum';
import { WaterfallCanvas } from './components/WaterfallCanvas';
import { useProvisioner } from './hooks/useProvisioner';
import { useSensorNode } from './hooks/useSensorNode';
import { useWhisperNode } from './hooks/useWhisperNode';
import { DEFAULT_DEVICE_ID } from './iot/provision';
import { hex8 } from './whisper/text';

const ALICE_ID = 0x01;
const BOB_ID = 0x02;

type Mode = 'chat' | 'iot';
type IotRole = 'provisioner' | 'sensor';

export function App() {
  const [mode, setMode] = useState<Mode>('chat');
  const [iotRole, setIotRole] = useState<IotRole>('provisioner');
  const [loopback, setLoopback] = useState(false);
  const [liveId, setLiveId] = useState(ALICE_ID);
  const [liveTarget, setLiveTarget] = useState(BOB_ID);
  const [volume, setVolume] = useState(50);
  const [lossPercent, setLossPercent] = useState(0);
  const [profile, setProfile] = useState<AcousticProfile>(DEFAULT_PROFILE);
  // The ID printed on the sensor, and the ID typed into the phone. They start equal.
  const [sensorDeviceId, setSensorDeviceId] = useState(DEFAULT_DEVICE_ID);
  const [phoneDeviceId, setPhoneDeviceId] = useState(DEFAULT_DEVICE_ID);

  // One in-memory "room" and one simulated spectrum shared by every simulated node.
  const bus = useMemo(() => new LoopbackBus(), []);
  const spectrum = useMemo(() => new SimulatedSpectrum(), []);
  const kind = loopback ? 'loopback' : 'live';
  const chat = mode === 'chat';
  const iot = mode === 'iot';

  const left = useWhisperNode({
    name: loopback ? 'alice' : 'me',
    enabled: chat,
    nodeId: loopback ? ALICE_ID : liveId,
    targetId: loopback ? BOB_ID : liveTarget,
    kind,
    bus,
    spectrum,
    lossPercent,
    volume,
    profile,
  });
  const right = useWhisperNode({
    name: 'bob',
    enabled: chat && loopback,
    nodeId: BOB_ID,
    targetId: ALICE_ID,
    kind,
    bus,
    spectrum,
    lossPercent,
    volume,
    profile,
  });

  const provisioner = useProvisioner({
    enabled: iot && (loopback || iotRole === 'provisioner'),
    kind,
    bus,
    spectrum,
    profile,
    lossPercent,
    volume,
  });
  const sensor = useSensorNode({
    enabled: iot && (loopback || iotRole === 'sensor'),
    kind,
    bus,
    spectrum,
    profile,
    lossPercent,
    volume,
    deviceId: sensorDeviceId,
  });

  const liveAnalyser = chat ? left.analyser : iotRole === 'provisioner' ? provisioner.analyser : sensor.analyser;

  return (
    <div className={`app profile-${profile}`}>
      <label className="loopback-switch" title="Simulated nodes in this tab, no sound needed">
        <input type="checkbox" checked={loopback} onChange={(e) => setLoopback(e.target.checked)} />
        <span>Loopback Simulation</span>
      </label>

      <header className="top">
        <h1 className="brand">Whisper</h1>
        <p className="tagline">
          {chat
            ? 'Addressed messages over sound. Each one is acknowledged, or it tells you it failed.'
            : 'Set up a screenless device with a sound. The device chirps back when it is provisioned.'}
        </p>
        <div className="mode-switch" role="group" aria-label="Application mode">
          <button type="button" className="mode-btn" aria-pressed={chat} onClick={() => setMode('chat')}>
            P2P Chat
          </button>
          <button type="button" className="mode-btn" aria-pressed={iot} onClick={() => setMode('iot')}>
            Headless IoT Provisioner
          </button>
        </div>
      </header>

      <main className="main">
        <WaterfallCanvas
          profile={profile}
          {...(loopback ? { source: spectrum, simulated: true } : { analyser: liveAnalyser })}
        />

        <ProfileSelector profile={profile} onChange={setProfile} />

        <section className="card channel" aria-label="Channel settings">
          {loopback ? (
            <div className="field">
              <label htmlFor="loss">Simulated packet loss: {lossPercent}%</label>
              <input
                id="loss"
                type="range"
                min={0}
                max={100}
                step={5}
                value={lossPercent}
                onChange={(e) => setLossPercent(Number(e.target.value))}
              />
              <span className="hint">
                Drops that share of frames arriving at either node, ACKs included. Raise it to watch retransmissions; at 100% every send ends FAILED.
              </span>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="volume">Transmit volume: {volume}</label>
              <input id="volume" type="range" min={5} max={100} step={5} value={volume} onChange={(e) => setVolume(Number(e.target.value))} />
              <span className="hint">
                {chat
                  ? `Open this page on a second device, set the IDs to mirror each other (${hex8(ALICE_ID)} to ${hex8(BOB_ID)} and back), and start both radios.`
                  : 'Open this page on a second device: one plays Role A (phone), the other Role B (device). Use the same Device ID on both and start both radios.'}
              </span>
            </div>
          )}
        </section>

        {chat && loopback && (
          <div className="panes">
            <NodePane
              title="Node 0x01 (Alice)"
              idPrefix="alice"
              node={left}
              nodeId={ALICE_ID}
              targetId={BOB_ID}
              loopback
              profile={profile}
              onNodeId={() => undefined}
              onTargetId={() => undefined}
            />
            <NodePane
              title="Node 0x02 (Bob)"
              idPrefix="bob"
              node={right}
              nodeId={BOB_ID}
              targetId={ALICE_ID}
              loopback
              profile={profile}
              onNodeId={() => undefined}
              onTargetId={() => undefined}
            />
          </div>
        )}

        {chat && !loopback && (
          <div className="panes panes-single">
            <NodePane
              title="This device"
              idPrefix="me"
              node={left}
              nodeId={liveId}
              targetId={liveTarget}
              loopback={false}
              profile={profile}
              onNodeId={setLiveId}
              onTargetId={setLiveTarget}
            />
          </div>
        )}

        {iot && loopback && (
          <div className="panes">
            <IotProvisionerPane node={provisioner} loopback deviceId={phoneDeviceId} onDeviceId={setPhoneDeviceId} />
            <SensorDevicePane
              node={sensor}
              loopback
              deviceId={sensorDeviceId}
              onDeviceId={setSensorDeviceId}
              phoneRttMs={provisioner.attempt?.phase === 'provisioned' ? provisioner.attempt.rttMs : null}
            />
          </div>
        )}

        {iot && !loopback && (
          <>
            <div className="mode-switch role-switch" role="group" aria-label="This device plays">
              <button type="button" className="mode-btn" aria-pressed={iotRole === 'provisioner'} onClick={() => setIotRole('provisioner')}>
                Role A: Provisioner (phone)
              </button>
              <button type="button" className="mode-btn" aria-pressed={iotRole === 'sensor'} onClick={() => setIotRole('sensor')}>
                Role B: Headless sensor node
              </button>
            </div>
            <div className="panes panes-single">
              {iotRole === 'provisioner' ? (
                <IotProvisionerPane node={provisioner} loopback={false} deviceId={phoneDeviceId} onDeviceId={setPhoneDeviceId} />
              ) : (
                <SensorDevicePane node={sensor} loopback={false} deviceId={sensorDeviceId} onDeviceId={setSensorDeviceId} phoneRttMs={null} />
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
