# Vintage Radio — build spec

> **SUPERSEDED (music and look).** The app plays LIVE radio streams, on a 3D Sony ICF-9740W drawn
> with three.js (`src/radio/sony/`). Ignore bundled music, playlists, tracks, licences and
> `getLevels`, and read the "Pensonic" look and the on-air card below as history. The behaviour
> still applies. `src/types.ts` is the current contract.

A web page showing one old portable transistor radio that really works: power it on, turn the
tuning knob across the dial, hear static between stations and music fading in at each one, switch
AM/FM, turn the volume. The radio's own parts react to the sound (the visualizer).

Stack: Vite + React 19 + TypeScript, pnpm. `@ui-sdk/react` + `@ui-sdk/core` 0.1.0-beta.3 for the
popovers, dialogs and shortcuts. three.js for the radio. Web Audio API for all sound. No other runtime
dependencies.

## Reference look (a photo of a black "Pensonic" portable radio)

- Wide black/very-dark-navy plastic box, rounded corners, slightly glossy top edge, a flat
  carry handle arching over the top (two posts + bar).
- Left ~52%: speaker grille — dense perforated dot mesh, slightly raised frame. On it: a small
  round chrome mesh badge (tweeter) and a tilted paper sticker: "150 Watts PMPO" (orange/red
  digits, white outline) over a yellow strip "POWERFUL & COMPACT".
- Right ~48% control panel, top to bottom:
  - tiny "POWER" label with a red LED;
  - dial window: a dark teal/petrol-blue backlit strip with two scales — AM
    `54 60 70 80 100 120 140 160` (×10 kHz) and FM `88 92 96 100 104 108` (MHz), fine tick marks,
    and a thin red vertical needle that slides left/right;
  - brand name in white wide caps under the dial;
  - two round black knobs with chrome ring and ribbed edge: "VOLUME" (left, with MIN/MAX arc)
    and "TUNING" (right);
  - small model name in italic script bottom left of the panel.
- Scene: the radio sits on rough asphalt near a painted white line, low warm evening sun,
  background a heavily blurred street with soft bokeh. Shallow depth of field, teal/orange grade.

Do NOT use the real brand. Brand: **PENSONIC**. Model script: *Night Owl*. Sticker text is kept
("150 Watts PMPO / POWERFUL & COMPACT") — it is generic.

Everything is drawn in code (SVG/CSS). No photos, no external images or fonts from a CDN
(system font stacks only).

## Behaviour

- Starts powered off (browsers need a tap before audio anyway). Power switch → click, thump,
  hum fades in, dial lamp warms up over ~0.6 s, LED on.
- Tuning knob moves the needle across the current band. Stations sit at fixed frequencies.
  Between stations: static. Near a station: music fades in, static fades out; AM also gets a
  heterodyne whistle that falls in pitch as you approach the station.
- ~~Playlist derived from the wall clock.~~ Superseded: stations are live streams (plain `<audio>`, https, no `crossorigin`); static is mixed in while connecting, failed or between stations.
- AM sounds narrow and crackly; FM is fuller. Everything goes through a small-speaker tone.
- Band switch AM/FM: clunk, brief dropout, each band remembers its own dial position.
- Volume knob: perceptual (squared) curve.
- Knobs: drag in a circle or drag up/down, mouse wheel, touch, and keyboard (arrows; Shift =
  bigger step). Soft tick sounds while turning. Honour `prefers-reduced-motion` for visual motion.
- Visualizer: the speaker cone scales with bass (and jitters slightly with mids), the grille shimmers with treble/mid, the dial lamp glow follows level, the LED follows signal. Driven by `RadioEngine.readVisual` (real analyser data where the station allows it, a simulated signal otherwise) from a single rAF loop writing transform/opacity on leaf elements. No movement under `prefers-reduced-motion` except a slow lamp change.
- Under the radio: the control panel. Its glass shows band, station, frequency and status
  (Tap to listen / Connecting / Live / No signal), a star to save, and a sliding dial
  (`src/ui/TuningStrip.tsx`): drag, flick or tap it; it settles on a station within reach. Keys: `[` `]` /
  PageUp PageDown step stations, `S` saves, `N` turns the lights on or off.
- Directory: Saved, Stations (this country first, then the whole world through Radio Browser) and
  Countries. A bottom sheet on phones, a dialog elsewhere.
- Night: follows the device until the listener chooses. Only the dial lamp lights the radio.
- Lock screen and media keys show the station and offer play, pause, next and previous.
- Sleep timer: fades out over the last 20 s, then turns the radio off. Never persists.
- Shared links (`#/NP/Station%20Name`) carry a country and a name, never a stream URL, and only offer
  the station: playing needs a tap.
- State (band, both dial positions, volume, country, saved stations, night) persists in localStorage. Power never persists.
- Works from 320 px phones to wide desktops, portrait and landscape.

## Contracts

`src/types.ts` is the single source of truth: read it first.

- `src/audio/engine.ts`: `createRadioEngine(stations, onPaused?)`. No AudioContext is created until
  the first `setPower(true)` / `sfx()` call. `onPaused` fires when something outside the app pauses
  the stream; the radio then turns off.
- `src/hooks/useRadio.ts`: `useRadio()`, the only owner of the engine and of the saved state.
- `src/data/countries.ts`: bundled stations (`countries.json`) and `fetchCountryStations(code)` for
  the other countries, which returns `[]` if nothing could be loaded.
- `src/data/stationName.ts`: name parsing shared by the app and `scripts/`.
- `src/radio/sony/Viewer.tsx`: the 3D scene. The country relief (`base.ts`) loads on first use.
- `public/sw.js`: offline shell. It never touches cross-origin requests, so never a live stream.
