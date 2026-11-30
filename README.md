# GhostAcoustics

**Airtime-Budgeted Acoustic Application Development Kit**

> *"Sound as a clock, not a cable; every byte costs physical seconds."*

GhostAcoustics is a TypeScript monorepo and protocol toolkit for building short-range, zero-infrastructure applications that communicate over sound (speakers and microphones). Because acoustic links run at roughly 8–16 bytes/second, GhostAcoustics treats airtime as a hard compile-time and runtime budget—bit-packing application schemas into compact binary frames with CRC-32 integrity, half-duplex hardware guards, and Stop-and-Wait ARQ.

---

## Architecture

```
+-------------------------------------------------------------------------+
|                        Skeleton Crew Applications                       |
|                                                                         |
|   +-------------------------------+   +-----------------------------+   |
|   |       apps/venue-sync         |   |         apps/whisper        |   |
|   |   1-to-Many Stage Broadcast   |   |  P2P Chat & IoT Provisioner |   |
|   |  (Stage -> Audience, no Wi-Fi)|   |  (Stop-and-Wait ARQ + FFT)  |   |
|   +---------------+---------------+   +--------------+--------------+   |
|                   |                                  |                  |
+-------------------|----------------------------------|------------------+
                    |                                  |
                    v                                  v
+-----------------------------------+   +---------------------------------+
|  @ghost-acoustics/schema-compiler |   |     @ghost-acoustics/core       |
|  - Bit-packed schema compiler     |-->|  - 8B header + CRC-32 framing   |
|  - 32B / 4.0s budget enforcement  |   |  - Half-duplex AcousticSocket   |
|  - Generated TS types/serializers |   |  - WebAudio & Loopback channels |
+-----------------+-----------------+   |  - Profiles & 800Hz CW Morse    |
                  ^                     +----------------+----------------+
                  |                                      ^
                  +------------------+-------------------+
                                     |
                      +--------------+--------------+
                      |       tools/ghost-mcp       |
                      |  Local MCP server (stdio)   |
                      |  - check_airtime_budget     |
                      |  - generate_schema_scaffold |
                      |  - simulate_channel_noise   |
                      |  - inspect_packet_capture   |
                      |  - run_pbt_suite            |
                      +-----------------------------+
```

---

## Observed Preliminary Hardware Measurements

Preliminary live-device measurements recorded on speaker-to-microphone hardware using the bundled `ggwave` WASM modulator (desktop laptop + mobile browser over HTTPS, `n >= 5` frames per configuration). Continuous CI covers protocol, framing, and ARQ property-based invariants (`pnpm test:pbt`), while these acoustic figures represent preliminary live-device runs—see [docs/HARDWARE-BENCHMARKS.md](docs/HARDWARE-BENCHMARKS.md) for the full test methodology, distances, SNR formula, and v1 limitations:

| Profile | Carrier Band | Range | Measured SNR | Airtime (16B frame) | ARQ Loss | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Audible Fast** (`audible-fast`) | 1.86–6.20 kHz | 30+ ft | 23.3–30.8 dB | 2.14–2.48 s | 0% | Default profile; works on standard speakers & mics |
| **Silent Ghost** (`silent-ghost`) | 15.0–19.3 kHz | Shorter (hw-dependent) | Hardware-dependent | Identical frame budget | Hardware-dependent | Near-ultrasound; 14 kHz cascaded high-pass receive filter |
| **Haunted Atmosphere** (`haunted-atmosphere`) | 1.86–6.20 kHz + 300–800 Hz mask | Room-scale | Audible FSK + mask | Identical frame budget | 0% (clean room) | Procedural wind/creak mask faded inside drain window |
| **Resurrection CW Morse** (`transmitMorseBeacon`) | 800 Hz | Audible fallback | Tone-gated | Variable (1–4 chars) | Unacknowledged | Emergency/resurrection beacon; requires audible profile |

---

## Quickstart & Solo-Judge Loopback Guide

### Prerequisites
- **Node.js** `>= 20` (tested on Node 22)
- **pnpm** `10.x`

### 1. Install, Compile Schemas, and Verify PBT Suites

```bash
pnpm install
pnpm compile
pnpm test:pbt
```

### 2. Run the Skeleton Crew Apps

```bash
# Terminal 1: Venue Sync (1-to-many broadcast)
pnpm --filter venue-sync dev

# Terminal 2: Whisper (P2P Stop-and-Wait ARQ + Headless IoT Provisioner)
pnpm --filter whisper dev
```

### 3. Single-Tab Loopback Simulation (No Microphone/Speaker Needed)

Both `apps/venue-sync` and `apps/whisper` include a **Loopback Simulation** toggle in the top bar:

1. Open either app in a single browser tab.
2. Check **Loopback Simulation** in the top corner.
3. Both endpoints now run in-memory over a shared `LoopbackBus`—no microphone permissions, speakers, or second device are required:
   - **Venue Sync:** Trigger stage cues or emergency beacons in the Stage panel and observe the live Audience receiver reaction in the same tab.
   - **Whisper:** Send addressed P2P messages between Alice (`0x01`) and Bob (`0x02`) with Stop-and-Wait ACKs and simulated packet loss, or switch to **Headless IoT Provisioner** to chirp provisioning credentials to a screenless sensor node.

---

## Kiro Footprint & Engineering Trail

This repository was engineered using spec-driven Kiro workflows:

- **Steering Rules (`.kiro/steering/`):**
  - `01_airtime_budget_rules.md` — Enforces the 32-byte / 4.0-second single-frame datagram limit, bit-packing rules, and shared bitrate constants.
  - `02_audio_hardware_guards.md` — Mandates `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`, half-duplex `IDLE -> LISTENING -> TRANSMITTING -> DRAINING -> LISTENING` discipline, and the 14 kHz ultrasound carve-out.
- **Specifications (`.kiro/specs/`):**
  - `spec_01_frame_packing.md` — Binary wire framing (`0xAA55` sync, 8-byte header, CRC-32 trailer, 64-byte MTU ceiling).
  - `spec_02_property_based_tests.md` — Property-based testing invariants using `fast-check`.
  - `spec_03_schema_compiler.md` — Bit-packing schema compiler and TypeScript codegen.
  - `spec_04_live_schema_generation.md` — Live schema scaffolding and budget enforcement.
- **Automation Hooks (`.kiro/hooks/`):**
  - `on-schema-created-pbt.json`, `on-schema-saved-pbt.json`, `on-schema-change-pbt.sh`, and `pre-commit-airtime-guard.sh`.
- **Custom Agent (`.kiro/agents/`):**
  - `protocol-architect.md` — Custom Protocol Architect agent for designing schemas, verifying airtime budgets via `ghost-mcp`, and preserving wire compatibility.
- **Local MCP Server (`tools/ghost-mcp/`):**
  - Exposes `check_airtime_budget`, `generate_schema_scaffold`, `simulate_channel_noise`, `inspect_packet_capture`, and `run_pbt_suite` over stdio.

---

## Honest Architectural Scope & Attributions

- **Audio Modulation (`ggwave` WASM, MIT):** Acoustic FSK modulation and demodulation are powered by [ggwave](https://github.com/ggerganov/ggwave) compiled to WebAssembly (MIT License).
- **Single-Frame Unencrypted v1 Payloads:** GhostAcoustics v1 prioritizes deterministic single-frame airtime (`<= 32` wire bytes, `<= 4.0` s) over multi-frame fragmentation or session encryption. While `Flags.ENCRYPTED` (`0x08`) is reserved in the wire header, v1 application payloads are transmitted unencrypted and unauthenticated beyond CRC-32 error detection.
- **14 kHz Ultrasound Filter Carve-Out:** Browser voice-processing filters (echo cancellation, noise suppression, AGC) are explicitly disabled on all capture paths. The sole intentional receive-chain filter is in `silent-ghost` (`15.0–19.3 kHz`), which cascades two `BiquadFilterNode` high-pass stages at `14 kHz` to reject ambient room noise without attenuating the lowest carrier tone.
