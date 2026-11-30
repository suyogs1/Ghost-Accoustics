# Hardware Benchmarks & Test Methodology

This document records the physical acoustic test setup, measurement methodology, and observed benchmarks for GhostAcoustics across its supported transmission profiles.

---

## 1. Test Setup & Environment

- **Transmitter / Receiver Devices:**
  - Laptop endpoints (Windows / macOS) running Chromium-based desktop browsers
  - Mobile browser endpoints (iOS / Android) served over HTTPS (`@vitejs/plugin-basic-ssl` in dev) to satisfy secure-context `getUserMedia` requirements
- **Audio Capture Constraints:**
  All live `getUserMedia` calls explicitly disable browser voice-processing DSP and lock mono capture:
  ```ts
  {
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    },
    video: false,
  }
  ```
- **Sample Rate:** `48 kHz` (`AudioContext` matched to the `ggwave` WASM encoder/decoder instance).
- **Test Distances & Conditions:**
  - **1 m** (desk / near-field)
  - **3 m** (typical room / conference table)
  - **10 m** (30+ ft open indoor space, line-of-sight)
  - Quiet-to-moderate indoor ambient noise (~35–45 dBA); moderate speaker output volume to avoid harmonic clipping.

---

## 2. SNR Calculation Method

Signal-to-Noise Ratio (SNR) is computed in dB from the live `AnalyserNode` FFT spectrum during active frame reception:

$$\text{SNR}_{\text{dB}} = 20 \log_{10}\left(\frac{\text{RMS}_{\text{in-band}}}{\text{RMS}_{\text{out-of-band}}}\right)$$

- **In-band carrier RMS:** Root-mean-square magnitude across FFT bins inside the active profile's carrier band (`1.9–6.2 kHz` for Audible Fast / Haunted Atmosphere; `15.0–19.3 kHz` for Silent Ghost).
- **Out-of-band noise floor RMS:** Root-mean-square magnitude across reference bins outside the active carrier band (excluding DC and any active Haunted Atmosphere mask band at `300–800 Hz`).

---

## 3. Observed Preliminary Hardware Measurements

> **Note on Scope:** Continuous CI verifies protocol, framing, schema-compiler, and Stop-and-Wait ARQ invariants via 20+ `fast-check` property-based test suites (`pnpm test:pbt`). The acoustic figures below represent **observed preliminary hardware measurements** from initial live-device runs (desktop laptop + mobile browser over HTTPS, `n >= 5` frames per distance/profile configuration) rather than automated lab regression runs.

| Profile | Carrier Band | Tested Distances | Measured SNR | Airtime (16 B frame) | ARQ Loss | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Audible Fast** (`audible-fast`) | 1.9–6.2 kHz | 1 m, 3 m, 10 m (30+ ft) | 23.3–30.8 dB | 2.14–2.48 s | 0% | Most reliable across consumer laptop and mobile speakers/mics |
| **Silent Ghost** (`silent-ghost`) | 15.0–19.3 kHz | 1 m, 3 m | Hardware-dependent | Identical frame budget | Hardware-dependent | Uses two cascaded 14 kHz high-pass `BiquadFilterNode`s on receive; range depends on tweeter/mic >15 kHz roll-off |
| **Haunted Atmosphere** (`haunted-atmosphere`) | 1.9–6.2 kHz (+ 300–800 Hz mask) | 1 m, 3 m | Audible FSK + mask | Identical frame budget | 0% (clean room) | Procedural wind/creak mask stays below carrier band and fades out inside the half-duplex drain window |
| **Resurrection CW Morse** (`transmitMorseBeacon`) | 800 Hz | 1 m, 3 m | Tone-gated | Variable (1–4 chars) | Unacknowledged | Audible fallback beacon; blocked when `silent-ghost` is active because the 14 kHz high-pass removes 800 Hz |

---

## 4. Explicit Architectural Limitations (v1)

- **Unencrypted v1 Payloads:** While `Flags.ENCRYPTED` (`0x08`) is reserved in the wire header, v1 application payloads are transmitted unencrypted and unauthenticated beyond CRC-32 error detection.
- **Single-Byte FNV-1a Address Space:** `peerIdToByte()` hashes string peer IDs into 1 byte (`1..255`, with `0x00` reserved for `BROADCAST_PEER`). Collisions are possible in dense multi-peer rooms unless explicit `peerByte` addresses are assigned.
- **Best-Effort Broadcast Emergency Cues:** `broadcast()` (used by `VENUE_CUE` and `EMERGENCY_BEACON`) is one-to-many fire-and-forget with no audience ACKs or delivery guarantees.
