# Spec 06: MorseResurrect (CW fallback) and The Phantom Toll

EARS requirements. Implementation: `packages/core/src/transport/MorseResurrect.ts`, `AcousticSocket.transmitMorseBeacon`, `apps/whisper/src/components/TelegraphCard.tsx`, `apps/venue-sync/src/audio/PhantomToll.ts`.

## MorseResurrect

1. THE encoder SHALL accept 1-4 characters from A-Z and 0-9 (case-insensitive) and SHALL reject anything else with a `RangeError`.
2. THE encoder SHALL use international Morse with a 60 ms dot, a 180 ms dash, a 60 ms gap inside a letter and a 180 ms gap between letters.
3. THE encoder SHALL key a single 800 Hz sine `OscillatorNode` through a gain envelope with 5 ms ramps, so the keying does not click.
4. THE decoder SHALL classify each audio chunk as carrier or no carrier with a Goertzel filter at 800 Hz, requiring both a minimum level (about -50 dBFS) and that at least 35% of the chunk's energy sits at 800 Hz.
5. THE decoder SHALL measure tone and gap lengths in samples, treat tones of 120 ms or more as dashes and tones under 30 ms as noise, close a letter after 120 ms of silence and emit the message after 700 ms of silence.
6. IF a carrier lasts longer than 1 s, THEN THE decoder SHALL discard the partial message (a steady tone is not telegraphy).

## Socket integration

7. `AcousticSocket.transmitMorseBeacon(text)` SHALL queue behind any send in flight, mute input while keying and through the drain window, and resolve with the text, the dots and dashes, and the estimated and measured durations.
8. WHILE the socket is transmitting or draining, THE socket SHALL NOT emit `morse_detected`.
9. WHEN a Morse message decodes, THE socket SHALL emit `morse_detected` with the text.
10. IF the profile is Silent Ghost, THEN `transmitMorseBeacon` SHALL reject, because the ultrasound receive filter removes 800 Hz.
11. IN loopback mode THE channel SHALL deliver the text to the other endpoints after the real keying duration, subject to the simulated loss rate.

## Whisper telegraph card

12. THE telemetry panel SHALL contain a collapsible "Resurrection Fallback: Acoustic Telegraph" card, collapsed by default.
13. THE card SHALL show the dots and dashes and on-air time before sending, and a "Send CW Telegraph (Morse Fallback)" button.
14. THE card SHALL log sent (TX) and received (RX) messages with a telegraph-key icon, the text and the dots and dashes.
15. WHILE the Silent Ghost profile is selected, THE send button SHALL be disabled with an explanation.

## The Phantom Toll (venue-sync)

16. WHILE the Haunted Mask profile is selected, THE stage SHALL play a synthesised bell (seven inharmonic partials, fundamental 185 Hz, low-passed at 900 Hz) under each live cue transmission.
17. THE bell SHALL strike at the start of the cue and every 1.6 s while the cue is on the air, and SHALL fade out inside the half-duplex drain window.
18. THE bell's partials SHALL stay below 1 kHz, clear of the 1.9-6.2 kHz data band.
19. IN any other profile, and in loopback mode, THE stage SHALL NOT play the bell.
