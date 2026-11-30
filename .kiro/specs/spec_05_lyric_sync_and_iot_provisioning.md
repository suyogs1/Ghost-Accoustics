# Spec 05: Lyric Sync (venue-sync) and Headless IoT Provisioning (whisper)

EARS requirements for two capabilities added inside the existing apps. Schemas: `LYRIC_SYNC` (`0x13`, 3 B payload, 15 B frame, 1.875 s) and `IOT_PROVISION` (`0x21`, up to 14 B payload, 26 B frame, 3.25 s).

## Lyric / commentary sync

1. THE app SHALL ship the lyric pack with the client; THE `LYRIC_SYNC` packet SHALL carry only `songId`, `stanzaIdx` and `lineIdx`.
2. WHEN a `LYRIC_SYNC` packet decodes, THE listener SHALL light the cued line and scroll its viewport to keep that line centred, using smooth scrolling unless the user prefers reduced motion.
3. THE lit line SHALL play word-by-word kinetic typography, and SHALL replay it when the same line is cued again.
4. THE listener SHALL show `Synced Line #X (Song #Y) | Clock Delta: <ms>`, where X is the 1-based line number in the song.
5. THE clock delta SHALL be the listener's free-running lyric clock minus the cue's position on the song timeline, measured at decode; the first cue SHALL report 0 and be marked as the first sync.
6. BETWEEN cues THE listener SHALL advance line by line from each line's duration, and each cue SHALL re-anchor that clock.
7. IF the cue names an unknown song or a line outside the pack, THEN THE listener SHALL show an "Unknown cue" badge and SHALL NOT light a line.
8. THE stage SHALL offer Verse 1, Chorus and Bridge cue buttons plus a Next line button.
9. WHILE Loopback Simulation is on, THE app SHALL show three virtual listeners (clock on time, +2.0% fast, 1.5% slow) following the same cues, so their clock deltas differ.
10. THE Live Lyrics View SHALL be an audience-side toggle, off by default.

## Headless IoT provisioning

11. THE provisioner (Role A) SHALL send `IOT_PROVISION` as a unicast datagram with Stop-and-Wait ARQ to the wire address derived from the device ID, `(deviceId mod 253) + 1`.
12. THE provisioner SHALL generate a fresh non-zero 32-bit network token for every beacon from the browser's CSPRNG.
13. THE setup key SHALL be limited to 8 UTF-8 bytes, and the UI SHALL show the beacon's frame size and airtime before sending.
14. THE sensor (Role B) SHALL accept a beacon only when the frame passed CRC-32, the beacon's device ID equals its own, the network token is non-zero and the setup key is non-empty.
15. WHEN a beacon is accepted, THE sensor SHALL store the token and key, switch its status LED from pulsing red ("Awaiting Proximity Setup") to solid green ("Provisioned & Connected"), and the socket SHALL send the standard ACK.
16. IF a beacon is refused, THEN THE sensor SHALL NOT send an ACK and SHALL keep the LED red, so the provisioner reports a failure after its retries.
17. THE LED state SHALL also be stated in text; colour SHALL NOT be the only signal.
18. THE sensor SHALL show Stop-and-Wait telemetry: RTT (measured by the phone), signal level of the beacon, whether the token was verified, and the ACK reply time (decode to end of chirp).
19. THE UI SHALL state that the beacon is not encrypted, and that "token verified" means addressing, integrity and sanity checks, not authentication.
20. WHILE Loopback Simulation is on, THE app SHALL show both roles side by side on the in-memory bus, with the simulated packet-loss slider applying to the beacon and the ACK.
