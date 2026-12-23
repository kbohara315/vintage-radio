# Vintage Radio — live Nepali stations on a vintage set

A hobby web app: one vintage radio, rendered in 3D, that plays live radio from Nepal and other
countries. Switch it on, turn the tuning knob (or use the keys), and hear static between stations
and the live stream when you land on one. Stations with a known FM frequency sit on it (in
countries other than Nepal the rest fill free FM spots); the others are parked on the AM dial and
labelled "Internet stations".

Vite + React 19 + TypeScript, three.js for the radio, Web Audio for the static and clicks,
`@ui-sdk/react` for the popovers, the dialog and the keyboard shortcuts.

## Run

```sh
pnpm install
pnpm dev        # http://localhost:5173
pnpm build      # type-check + production build
pnpm test
```

## Stations

```sh
pnpm build-stations    # rebuild Nepal's list, src/data/stations.json
pnpm build-countries   # rebuild src/data/countries.json, which the app reads (Nepal comes from stations.json)
pnpm check-stations    # probe Nepal's stream URLs and report the ones that no longer answer
```

The lists come from the community-run [Radio Browser](https://www.radio-browser.info) database;
countries that are not bundled are fetched from it in the browser. The generators need Node 22.18
or newer, cache responses in `scripts/.cache` (`--refresh` refetches), and write nothing if a list
cannot be fetched or comes out empty or below half its previous size. Stations come and go; re-run
`check-stations` now and then.

To fix Nepal's `analyser` flags in both files, run `pnpm check-stations --write`.

### Streams, CORS and https

- For bundled stations, whether a stream can be analysed is decided at build time:
  `pnpm build-stations`, `pnpm build-countries` and `pnpm check-stations --write` probe each stream the way a browser would and record `analyser: true`
  only if it can be played with `crossorigin="anonymous"` (CORS allowed). Only those are played
  that way and fed to a Web Audio analyser; the rest are played plainly.
- **https only.** The page is meant to be served over https, and browsers block http audio on
  an https page (mixed content), so only `https://` stream URLs are used.
- Nothing is proxied, re-streamed or recorded: the browser talks straight to each station's own
  server. A station that is offline or blocks browsers shows "No signal — stream unreachable".

## Visualizer

The speaker cloth brightens with bass and the dial glows with overall level. Stations with
`analyser: true` use the real audio; the others (and static, connecting or failed states) use a
simulated signal. Nothing moves when the radio is off or with `prefers-reduced-motion`.

## Country base

The radio starts on its own. Toggle **Map** in the receiver bar to display a relief table cut to
the outline of the selected country, with north to the back. The browser remembers your choice.
The camera intro plays when you turn Map on and skips on reload or with reduced motion enabled.

`pnpm build-country-bases` regenerates `src/data/country-bases.json`, which is bundled, so
nothing is fetched at runtime. Run it again if the country list changes; it fails if a country has
no outline. Sources, both in the public domain:

- Outlines: [Natural Earth](https://www.naturalearthdata.com) 1:10m Admin-0 v5.1.2
  ([terms](https://www.naturalearthdata.com/about/terms-of-use/)), simplified.
- Relief: [NOAA ETOPO1](https://www.ncei.noaa.gov/products/etopo-global-relief-model) (Amante and
  Eakins, 2009, doi:10.7289/V5C8276M), averaged to a coarse grid.

The base is decorative. Heights are exaggerated and normalised per country, and countries less than
40 km across get a generic rise instead of measured relief. Distant parts (Alaska, Hawaii, Svalbard,
the Canary Islands) are left out so that the main shape stays readable, and archipelagos too sparse
to show as a group use their largest island. Boundaries follow Natural Earth's de facto view, except
that Somalia and Cyprus are shown whole and Crimea is part of Ukraine.

## Keys

Space or P power, B band, ←/→ tune (Shift for a bigger step), `[` / `]` or PageUp/PageDown
previous/next station on the current band, ↑/↓ volume, O loudness, `,` / `.` tone. The "Stations"
button opens a searchable list; picking a station tunes to it and switches the radio on. S saves the station, N turns
the lights on or off. The search covers this country first, then sends what you type to Radio Browser
to look worldwide.

## Install it as an app (PWA)

The production build is installable: `public/manifest.json` (icons in `public/icons/`), a
hand-written service worker (`public/sw.js`), and the iOS `apple-touch-icon` / meta tags.

- **Android (Chrome)**: use the **Install** button under the radio, or the browser menu → Install
  app. `src/ui/InstallButton.tsx` holds the captured `beforeinstallprompt` event.
- **iPhone / iPad**: Safari has no install prompt — Share → Add to Home Screen.
- Installed, it opens full screen (`display: standalone`). The shell and its bundles are cached on
  the first visit, so the radio still runs offline; the live streams obviously need a connection.
- The service worker is registered in production only (`src/pwa.ts`), and every path is relative,
  so the same build works from the GitHub Pages sub-path and from a domain root.

The icons in `public/icons/` (any + maskable) and `public/apple-touch-icon.png` are committed as
PNGs; there is no build step for them.
