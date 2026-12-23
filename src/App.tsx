import { useEffect, useState } from 'react'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { stationAtDial, useRadio } from './hooks/useRadio'
import { getCountryMeta } from './data/countries'
import Viewer from './radio/sony/Viewer'
import type { Control } from './radio/sony/interaction'
import { Credits } from './ui/Credits'
import { InstallButton } from './ui/InstallButton'
import { KeysHint } from './ui/KeysHint'
import { formatFreq } from './ui/OnAirCard'
import { Directory, type Page } from './ui/Directory'
import './App.css'

const icons = {
  power: 'M12 2v10 M6 5.5a9 9 0 1 0 12 0',
  previous: 'M5 5v14 M19 5 8 12l11 7z',
  next: 'M19 5v14 M5 5l11 7-11 7z',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c-5 4-5 14 0 18 5-4 5-14 0-18',
  stations: 'M3 6h2m4 0h12M3 12h2m4 0h12M3 18h2m4 0h12',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3z M9 2v17 M15 5v17',
  volume: 'M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M19 6q6 6 0 12',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
}
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  )
}

const shortcutsEnabled = () =>
  !document.querySelector('dialog[open], [role="dialog"][data-open]') &&
  !document.activeElement?.closest('input:not([type="range"]),select,textarea,[contenteditable="true"]')
// A focused slider keeps the arrows and PageUp/PageDown for itself.
const arrowsEnabled = () => shortcutsEnabled() && !document.activeElement?.matches('input[type="range"]')

const sceneKey = 'vintage-radio:scene'
function loadTable() {
  try {
    return localStorage.getItem(sceneKey) === 'table'
  } catch {
    return false
  }
}

export default function App() {
  const radio = useRadio()
  const [page, setPage] = useState<Page | null>(null)
  const [control, showControl] = useState<Control | null>(null)
  const [resetId, setResetId] = useState(0)
  const [table, setTable] = useState(loadTable)
  function toggleTable() {
    setTable(!table)
    try {
      localStorage.setItem(sceneKey, table ? 'radio' : 'table')
    } catch {
      // Keep switching views usable when storage is unavailable.
    }
  }
  const { power, band, freq, tuning, country, stations, volume } = radio
  const meta = getCountryMeta(country)
  const dial = freq[band]
  const tuned = stationAtDial(stations, band, dial)
  const locked = power && tuning.signal >= 0.5 ? tuning.station : null
  const station = power ? locked : tuned
  const state = !power
    ? 'Off'
    : !locked
      ? 'Static'
      : tuning.state === 'playing'
        ? 'Live'
        : tuning.state === 'failed'
          ? 'No signal'
          : 'Connecting'
  const name =
    station?.name ??
    (radio.loadingCountry ? 'Loading stations…' : !power ? 'Radio off' : 'Between stations')
  const frequency = formatFreq(band, dial)
  const feedback =
    control === 'volume'
      ? 'Volume ' + Math.round(volume * 100) + '%'
      : control === 'tone'
        ? 'Tone ' + Math.round(radio.tone * 100) + '%'
        : control === 'loudness'
          ? 'Loudness ' + (radio.loudness ? 'on' : 'off')
          : band + ' ' + frequency
  function step(forward: boolean) {
    if (forward) radio.nextStation()
    else radio.prevStation()
    if (!power) radio.togglePower()
  }
  useShortcut('space', radio.togglePower, {
    when: () => shortcutsEnabled() && !document.activeElement?.closest('button,a'),
  })
  useShortcut('p', radio.togglePower, { when: shortcutsEnabled })
  useShortcut('b', radio.toggleBand, { when: shortcutsEnabled })
  useShortcut('o', () => radio.setLoudness(!radio.loudness), { when: shortcutsEnabled })
  useShortcut(',', () => radio.setTone(radio.tone - 0.05), { when: shortcutsEnabled })
  useShortcut('.', () => radio.setTone(radio.tone + 0.05), { when: shortcutsEnabled })
  useShortcut('left', () => radio.nudgeFreq(-1), { when: arrowsEnabled })
  useShortcut('right', () => radio.nudgeFreq(1), { when: arrowsEnabled })
  useShortcut('shift+left', () => radio.nudgeFreq(-10), { when: arrowsEnabled })
  useShortcut('shift+right', () => radio.nudgeFreq(10), { when: arrowsEnabled })
  useShortcut('up', () => radio.nudgeVolume(0.05), { when: arrowsEnabled })
  useShortcut('down', () => radio.nudgeVolume(-0.05), { when: arrowsEnabled })
  useShortcut(']', () => step(true), { when: shortcutsEnabled })
  useShortcut('[', () => step(false), { when: shortcutsEnabled })
  useShortcut('pagedown', () => step(true), { when: arrowsEnabled })
  useShortcut('pageup', () => step(false), { when: arrowsEnabled })
  const { nudgeFreq, nudgeVolume } = radio
  useEffect(() => {
    // useShortcut ignores event.repeat, so holding an arrow is handled here.
    function repeat(e: KeyboardEvent) {
      if (!e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !arrowsEnabled()) return
      const steps = e.shiftKey ? 10 : 1
      if (e.key === 'ArrowLeft') nudgeFreq(-steps)
      else if (e.key === 'ArrowRight') nudgeFreq(steps)
      else if (e.key === 'ArrowUp' && !e.shiftKey) nudgeVolume(0.05)
      else if (e.key === 'ArrowDown' && !e.shiftKey) nudgeVolume(-0.05)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', repeat)
    return () => window.removeEventListener('keydown', repeat)
  }, [nudgeFreq, nudgeVolume])
  return (
    <main className="listening">
      <div className="scene-view">
        <Viewer receiver={radio} onControl={showControl} resetId={resetId} table={table} />
        {control && <output className="reading">{feedback}</output>}
      </div>
      <div className="utilities">
        <InstallButton />
        <button aria-label="Reset view" title="Reset view" onClick={() => setResetId((id) => id + 1)}>
          <Icon name="reset" />
        </button>
        <KeysHint />
        <Credits stations={stations} country={meta} />
      </div>
      <div className="receiver-bar" role="group" aria-label="Radio controls">
        <button
          className="power"
          aria-label={power ? 'Turn radio off' : 'Turn radio on'}
          aria-pressed={power}
          title="Power"
          onClick={radio.togglePower}
        >
          <Icon name="power" />
        </button>
        <button
          className="seek"
          aria-label="Previous station"
          disabled={!stations.length}
          onClick={() => step(false)}
        >
          <Icon name="previous" />
        </button>
        <div className="readout" data-lit={power} data-status={state}>
          <button
            className="band"
            title="Switch AM / FM"
            aria-label={'Switch to ' + (band === 'FM' ? 'AM' : 'FM')}
            onClick={radio.toggleBand}
          >
            {band}
          </button>
          <div>
            <strong
              aria-live="polite"
              title={[name, station?.city, station?.genre].filter(Boolean).join(' · ')}
            >
              {name}
            </strong>
            <small>
              {frequency} <span>{state}</span>
            </small>
          </div>
        </div>
        <button
          className="seek"
          aria-label="Next station"
          disabled={!stations.length}
          onClick={() => step(true)}
        >
          <Icon name="next" />
        </button>
        <label className="level">
          <Icon name="volume" />
          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={100}
            value={Math.round(volume * 100)}
            onChange={(e) => radio.setVolume(e.target.valueAsNumber / 100)}
          />
        </label>
        <button
          className="browse country"
          aria-label={'Change country, ' + meta.name}
          onClick={() => setPage('Countries')}
        >
          <Icon name="globe" />
          <span>{meta.name}</span>
        </button>
        <button className="browse" onClick={() => setPage('Stations')}>
          <Icon name="stations" />
          Stations
        </button>
        <button
          className="browse map"
          aria-label="Country map table"
          aria-pressed={table}
          title={table ? 'Show radio only' : 'Show country map table'}
          onClick={toggleTable}
        >
          <Icon name="map" />
          Map
        </button>
      </div>
      {page && <Directory page={page} radio={radio} onPage={setPage} tuned={tuned} />}
    </main>
  )
}
