import { useCallback, useEffect, useState } from 'react'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { useMediaSession } from './hooks/useMediaSession'
import { useNight } from './hooks/useNight'
import { stationAtDial, useRadio } from './hooks/useRadio'
import { getCountryMeta, type Found } from './data/countries'
import { useSaved } from './data/saved'
import { readLink, resolveLink, stationLink } from './data/share'
import Viewer from './radio/sony/Viewer'
import type { Control } from './radio/sony/interaction'
import { Credits } from './ui/Credits'
import { InstallButton } from './ui/InstallButton'
import { KeysHint } from './ui/KeysHint'
import { formatFreq } from './ui/OnAirCard'
import { Icon } from './ui/icons'
import { SleepTimer } from './ui/SleepTimer'
import { TuningStrip } from './ui/TuningStrip'
import { Directory, type Page } from './ui/Directory'
import './App.css'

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
  const saved = useSaved()
  const [night, toggleNight] = useNight()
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
  const locked = power && tuning.signal >= 0.5 ? tuning.station : null
  const tuned = locked ?? stationAtDial(stations, band, dial)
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
  const name = station?.name ?? (radio.loadingCountry ? 'Loading stations…' : 'Between stations')
  const frequency = formatFreq(band, dial)
  const feedback =
    control === 'volume'
      ? 'Volume ' + Math.round(volume * 100) + '%'
      : control === 'tone'
        ? 'Tone ' + Math.round(radio.tone * 100) + '%'
        : control === 'loudness'
          ? 'Loudness ' + (radio.loudness ? 'on' : 'off')
          : band + ' ' + frequency
  const place = [station?.city, station?.genre].filter(Boolean).join(' · ')
  useMediaSession(radio, { title: name, artist: [frequency, station?.city ?? meta.name].join(' · ') })
  useEffect(() => {
    document.title = power && station ? `${station.name} · Vintage Radio` : 'Vintage Radio — live stations worldwide'
  }, [power, station])

  // A shared link only offers the station: browsers need a tap before any sound.
  const [offer, setOffer] = useState<Found | null>(null)
  const [message, setMessage] = useState('')
  const say = useCallback((text: string) => {
    setMessage(text)
    if (text) setTimeout(() => setMessage((now) => (now === text ? '' : now)), 4000)
  }, [])
  useEffect(() => {
    let current = 0
    async function open() {
      const link = readLink(location.hash)
      if (!link) return
      const id = ++current
      const found = await resolveLink(link).catch(() => null)
      if (id !== current) return
      history.replaceState(null, '', location.pathname + location.search)
      setOffer(found)
      if (!found) say(`Could not find ${link.name}`)
    }
    void open()
    window.addEventListener('hashchange', open)
    return () => {
      current++
      window.removeEventListener('hashchange', open)
    }
  }, [say])
  async function share() {
    if (!tuned) return
    const url = stationLink(country, tuned)
    try {
      if (navigator.share) await navigator.share({ title: `${tuned.name} on Vintage Radio`, url })
      else {
        await navigator.clipboard.writeText(url)
        say('Link copied')
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') say('Could not share this station')
    }
  }
  function save() {
    if (!tuned) return
    say(saved.isSaved(tuned) ? `Removed ${tuned.name}` : `Saved ${tuned.name}`)
    saved.toggle(country, tuned)
  }
  function press() {
    if (power) setPage('Stations')
    else if (tuned) radio.togglePower()
    else step(true)
  }
  function step(forward: boolean) {
    if (forward) radio.nextStation()
    else radio.prevStation()
    if (!power) radio.togglePower()
  }
  useShortcut('space', radio.togglePower, {
    when: () => shortcutsEnabled() && !document.activeElement?.closest('button,a'),
  })
  useShortcut('p', radio.togglePower, { when: shortcutsEnabled })
  useShortcut('s', save, { when: shortcutsEnabled })
  useShortcut('n', toggleNight, { when: shortcutsEnabled })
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
        <Viewer receiver={radio} onControl={showControl} resetId={resetId} table={table} night={night} />
        {control && <output className="reading">{feedback}</output>}
      </div>
      <div className="utilities">
        <InstallButton />
        <button aria-label="Share this station" title="Share this station" disabled={!tuned} onClick={share}>
          <Icon name="share" />
        </button>
        <button
          aria-label="Night light"
          aria-pressed={night}
          title={night ? 'Lights on' : 'Lights off'}
          onClick={toggleNight}
        >
          <Icon name={night ? 'sun' : 'moon'} />
        </button>
        <button aria-label="Reset view" title="Reset view" onClick={() => setResetId((id) => id + 1)}>
          <Icon name="reset" />
        </button>
        <KeysHint />
        <Credits stations={stations} country={meta} />
      </div>
      <div className="receiver-bar" role="group" aria-label="Radio controls">
        {offer && !message ? (
          <div className="notice">
            <span>
              {getCountryMeta(offer.country).flag} {offer.station.name}
            </span>
            <button
              onClick={() => {
                radio.playFrom(offer.country, offer.station)
                setOffer(null)
              }}
            >
              Listen
            </button>
            <button className="dismiss" aria-label="Dismiss" onClick={() => setOffer(null)}>
              ×
            </button>
          </div>
        ) : message ? (
          <p className="notice" aria-hidden="true">
            {message}
          </p>
        ) : state === 'No signal' ? (
          <div className="notice">
            <span>{name} is not answering. Still trying…</span>
            <button onClick={() => step(true)}>Next station</button>
          </div>
        ) : null}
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
          className="seek previous"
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
          <button className="now" title={power ? 'Show stations' : 'Listen'} onClick={press}>
            <strong>{name}</strong>
            <small>
              {frequency} <span>{power ? state : 'Tap to listen'}</span>
              {power && place && <i>{place}</i>}
            </small>
          </button>
          <button
            className="save"
            aria-label={'Save ' + (tuned?.name ?? 'station')}
            aria-pressed={saved.isSaved(tuned)}
            disabled={!tuned}
            onClick={save}
          >
            <Icon name="star" />
          </button>
          <TuningStrip
            band={band}
            freq={dial}
            stations={stations}
            lit={power}
            onTune={radio.setFreq}
            onTick={radio.tick}
          />
        </div>
        <span className="sr-only" aria-live="polite">
          {power ? `${name}, ${state}` : 'Radio off'}
        </span>
        <span className="sr-only" role="status">
          {message || (offer && `${offer.station.name} was shared with you`)}
        </span>
        <button
          className="seek next"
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
        <SleepTimer power={power} sleepAt={radio.sleepAt} setSleep={radio.setSleep} />
        <div className="places">
          <button
            className="browse country"
            aria-label={'Change country, ' + meta.name}
            onClick={() => setPage('Countries')}
          >
            <Icon name="globe" />
            <span>{meta.name}</span>
          </button>
          <button className="browse" aria-label="Stations" onClick={() => setPage('Stations')}>
            <Icon name="stations" />
            <span>Stations</span>
          </button>
          <button
            className="browse map"
            aria-label="Country map table"
            aria-pressed={table}
            title={table ? 'Show radio only' : 'Show country map table'}
            onClick={toggleTable}
          >
            <Icon name="map" />
            <span>Map</span>
          </button>
        </div>
      </div>
      {page && <Directory page={page} radio={radio} onPage={setPage} tuned={tuned} saved={saved} />}
    </main>
  )
}
