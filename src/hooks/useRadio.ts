import * as React from 'react'
import { createRadioEngine, type Receiver } from '../audio/engine'
import {
  DEFAULT_COUNTRY,
  WORLD_COUNTRIES,
  fetchCountryStations,
  getCountry,
  isStation,
  knownStations,
  withStation,
} from '../data/countries'
import { detectTimezoneCountry } from '../data/geo'
import {
  BAND_RANGE,
  type Band,
  type Station,
  type Tuning,
  type Levels,
  type VisualSource,
} from '../types'
import { SLEEP_FADE_MS, sleepGain } from './sleep'

const STORAGE_KEY = 'vintage-radio:v1'
const NO_TUNING: Tuning = { station: null, signal: 0, state: 'idle' }

/** Dial distance within which a station counts as "on the dial" for the station list. */
const AT_DIAL: Record<Band, number> = { FM: 0.15, AM: 8 }

const byBand = (list: readonly Station[], band: Band) =>
  list.filter((s) => s.band === band).sort((a, b) => a.freq - b.freq)

/** The station sitting under the dial (nearest within reach), or null. */
export function stationAtDial(list: readonly Station[], band: Band, freq: number): Station | null {
  let best: Station | null = null
  for (const s of list) {
    if (s.band !== band) continue
    const d = Math.abs(s.freq - freq)
    if (d <= AT_DIAL[band] && (!best || d < Math.abs(best.freq - freq))) best = s
  }
  return best
}

export interface RadioState {
  power: boolean
  band: Band
  freq: Record<Band, number>
  tone: number
  loudness: boolean
  volume: number
  country: string
}

const DEFAULTS: RadioState = {
  power: false,
  band: 'FM',
  freq: { FM: 91.2, AM: 760 },
  volume: 0.6,
  tone: 0.5,
  loudness: false,
  country: DEFAULT_COUNTRY,
}
// The radio is on exactly while the volume is above zero, so it always starts off, at zero.
const START_VOLUME = 0

const decimals = (step: number) => (String(step).split('.')[1] ?? '').length
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Clamp to the band and round to the dial step. */
export function clampFreq(band: Band, f: number) {
  const { min, max, step } = BAND_RANGE[band]
  const n = Math.round((clamp(f, min, max) - min) / step)
  return clamp(Number((min + n * step).toFixed(decimals(step))), min, max)
}

/** A station that came from a search, Saved or a link and is on no list, so it survives a reload. */
let guest: Station | null = null

/** Volume the radio returns to when switched on without turning the knob (Space / P). */
let lastVolume = DEFAULTS.volume

function load(): RadioState {
  const detected = detectTimezoneCountry()
  const initial = getCountry(detected).stations.find(s=>s.band==='FM')
  const state: RadioState = { ...DEFAULTS, country: detected, freq: { ...DEFAULTS.freq, FM: detected===DEFAULT_COUNTRY?DEFAULTS.freq.FM:initial?.freq??88.5 }, volume: START_VOLUME }
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown
    if (!raw || typeof raw !== 'object') return state
    const r = raw as Record<string, unknown>
    if (r.band === 'FM' || r.band === 'AM') state.band = r.band
    const f = r.freq as Record<string, unknown> | undefined
    if (f && typeof f === 'object') {
      for (const b of ['FM', 'AM'] as const) {
        if (typeof f[b] === 'number' && Number.isFinite(f[b])) state.freq[b] = clampFreq(b, f[b])
      }
    }
    if (typeof r.tone === 'number') state.tone = clamp(r.tone, 0, 1)
    state.loudness = r.loudness === true
    if (typeof r.volume === 'number' && Number.isFinite(r.volume)) lastVolume = clamp(r.volume, 0, 1) || DEFAULTS.volume
    if (typeof r.country === 'string' && WORLD_COUNTRIES.some((c) => c.code === r.country)) {
      state.country = r.country
    }
    if (isStation(r.guest)) guest = r.guest
  } catch {
    // unreadable storage or bad JSON: fall back to defaults
  }
  return state
}

export function useRadio() {
  const [state, setState] = React.useState<RadioState>(load)
  const [tuning, setTuning] = React.useState<Tuning>(NO_TUNING)
  const [initialStations] = React.useState(() => {
    const { stations } = getCountry(state.country)
    return guest ? withStation(stations, guest) : stations
  })
  const [stationsList, setStationsList] = React.useState<Station[]>(initialStations)
  const stateRef = React.useRef(state)
  const engineRef = React.useRef<Receiver | null>(null)
  const activeStationsRef = React.useRef<Station[]>([...initialStations])

  // Persist everything except power.
  React.useEffect(() => {
    const at = stationAtDial(stationsList, state.band, state.freq[state.band])
    const listed = at && knownStations(state.country).some(
      (s) => s.streamUrl === at.streamUrl && s.band === at.band && s.freq === at.freq,
    )
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          band: state.band,
          freq: state.freq,
          volume: state.volume > 0 ? state.volume : lastVolume,
          country: state.country,
          tone: state.tone,
          loudness: state.loudness,
          guest: listed ? null : at,
        }),
      )
    } catch {
      // storage unavailable (private mode, quota): not worth failing for
    }
  }, [state.band, state.freq, state.volume, state.country, state.tone, state.loudness, stationsList])

  const update = React.useCallback((patch: Partial<RadioState>) => {
    stateRef.current = { ...stateRef.current, ...patch }
    setState(stateRef.current)
  }, [])

  const [sleepAt, setSleepAt] = React.useState<number | null>(null)
  const sleepRef = React.useRef<number | null>(null)

  /** Gives the engine the knob's volume, less any sleep fade. The knob and saved volume never move. */
  const applyVolume = React.useCallback(() => {
    const at = sleepRef.current
    const gain = at === null ? 1 : sleepGain(at - Date.now())
    engineRef.current?.setVolume(stateRef.current.volume * gain)
  }, [])

  /** Sleep timer: minutes from now, or null to cancel. Ignored while the radio is off. */
  const setSleep = React.useCallback(
    (minutes: number | null) => {
      if (minutes !== null && !stateRef.current.power) return
      sleepRef.current = minutes === null ? null : Date.now() + minutes * 60_000
      setSleepAt(sleepRef.current)
      applyVolume()
    },
    [applyVolume],
  )

  const setPower = React.useCallback(
    (on: boolean) => {
      if (on === stateRef.current.power) return
      update({ power: on })
      if (!on) setSleep(null)
      // Called straight from the gesture so the AudioContext may start.
      engineRef.current?.setPower(on)
      engineRef.current?.sfx('switchClick')
    },
    [update, setSleep],
  )

  const setBand = React.useCallback(
    (band: Band) => {
      const s = stateRef.current
      if (band === s.band) return
      // Like a real set: the band switch does not touch the tuning mechanism. The needle (and the
      // tuning knob) stay where they are; the new band just reads whatever frequency that spot is.
      const from = BAND_RANGE[s.band]
      const to = BAND_RANGE[band]
      const at = (s.freq[s.band] - from.min) / (from.max - from.min)
      const freq = clampFreq(band, to.min + at * (to.max - to.min))
      update({ band, freq: { ...s.freq, [band]: freq } })
      const e = engineRef.current
      e?.sfx('bandClunk')
      e?.setBand(band)
      e?.setFrequency(freq)
    },
    [update],
  )

  const toggleBand = React.useCallback(
    () => setBand(stateRef.current.band === 'FM' ? 'AM' : 'FM'),
    [setBand],
  )

  /** Sets the dial of the current band. */
  const setFreq = React.useCallback(
    (f: number) => {
      const s = stateRef.current
      const next = clampFreq(s.band, f)
      if (next === s.freq[s.band]) return
      update({ freq: { ...s.freq, [s.band]: next } })
      engineRef.current?.setFrequency(next)
    },
    [update],
  )

  const setVolume = React.useCallback(
    (v: number) => {
      const next = clamp(Math.round(v * 100) / 100, 0, 1)
      if (next === stateRef.current.volume) return
      update({ volume: next })
      if (next > 0) lastVolume = next
      applyVolume()
      // Volume above zero is "on"; zero is "off".
      setPower(next > 0)
    },
    [update, applyVolume, setPower],
  )

  // A deadline rather than a countdown: background tabs run timers late.
  React.useEffect(() => {
    if (sleepAt === null) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      clearTimeout(timer)
      const left = sleepAt - Date.now()
      if (left <= 0) return setVolume(0)
      if (left < SLEEP_FADE_MS) applyVolume()
      timer = setTimeout(check, left > SLEEP_FADE_MS ? left - SLEEP_FADE_MS : Math.min(250, left))
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [sleepAt, applyVolume, setVolume])

  // One engine per mount. StrictMode safe.
  React.useEffect(() => {
    // Something outside the app paused the stream: turn the knob to Off, unless this engine is gone.
    const engine: Receiver = createRadioEngine(activeStationsRef.current, () => {
      if (engineRef.current === engine) setVolume(0)
    })
    engineRef.current = engine
    const s = stateRef.current
    engine.setBand(s.band)
    engine.setFrequency(s.freq[s.band])
    engine.setVolume(s.volume)
    engine.setSound(s.tone, s.loudness)
    const unsubscribe = engine.subscribe(setTuning)
    setTuning(engine.getTuning())
    return () => {
      unsubscribe()
      engine.destroy()
      engineRef.current = null
    }
  }, [setVolume])

  const setTone = React.useCallback((value: number) => {
    const tone = clamp(Math.round(value * 100) / 100, 0, 1)
    update({ tone })
    engineRef.current?.setSound(tone, stateRef.current.loudness)
  }, [update])

  const setLoudness = React.useCallback((loudness: boolean) => {
    if (stateRef.current.loudness === loudness) return
    update({ loudness })
    engineRef.current?.sfx('switchClick')
    engineRef.current?.setSound(stateRef.current.tone, loudness)
  }, [update])

  const [loadingCountry, setLoadingCountry] = React.useState<string | null>(null)
  const [countryError, setCountryError] = React.useState('')
  const request = React.useRef(0)
  const showStations = React.useCallback((list: Station[]) => {
    activeStationsRef.current.splice(0, activeStationsRef.current.length, ...list)
    setStationsList([...list])
  }, [])

  // Set while the list holds only what was known at tap time: the station to merge the rest around.
  const pinned = React.useRef<Station | null>(guest)
  const fill = React.useCallback(async (code: string) => {
    const id = request.current
    const list = await fetchCountryStations(code)
    const station = pinned.current
    if (id !== request.current || !station) return
    if (!list.length) {
      setCountryError('The other stations could not be loaded. Choose the country again to retry.')
      return
    }
    pinned.current = null
    // Whatever is under the needle keeps its object, so the engine does not reconnect it.
    const playing = engineRef.current?.getTuning().station
    const merged = withStation(list, station)
    showStations(playing ? withStation(merged, playing) : merged)
    // The engine only re-reads the list when the dial is set.
    const s = stateRef.current
    engineRef.current?.setFrequency(s.freq[s.band])
  }, [showStations])

  // Keep the current set playing until the chosen country has actually loaded.
  const setCountry = React.useCallback(async (code: string, restore = false) => {
    const id = ++request.current
    setCountryError('')
    if (code === stateRef.current.country && activeStationsRef.current.length) {
      setLoadingCountry(null)
      if (pinned.current) void fill(code)
      return true
    }
    setLoadingCountry(code)
    const list = await fetchCountryStations(code)
    if (id !== request.current) return false
    setLoadingCountry(null)
    if (!list.length) {
      setCountryError('No stations available. Try again or choose another country.')
      if (pinned.current) void fill(stateRef.current.country)
      return false
    }
    const s = stateRef.current
    const band = list.some(st => st.band === s.band) ? s.band : list[0].band
    const frequency = restore && band === s.band ? s.freq[band] : byBand(list, band)[0].freq
    pinned.current = null
    showStations(list)
    update({ country: code, band, freq: { ...s.freq, [band]: frequency } })
    const engine = engineRef.current
    if (band !== s.band) engine?.setBand(band)
    engine?.setFrequency(frequency)
    return true
  }, [update, showStations, fill])

  React.useEffect(() => {
    if (pinned.current) void fill(stateRef.current.country)
    else if (!activeStationsRef.current.length) void setCountry(stateRef.current.country, true)
    const pending = request
    return () => { pending.current++ }
  }, [setCountry, fill])

  /** Space / P: mute to zero, or bring the volume back to where it was. */
  const togglePower = React.useCallback(
    () => setVolume(stateRef.current.volume > 0 ? 0 : lastVolume),
    [setVolume],
  )

  /** Play any country's station. Reaches the engine with no await, so a tap may start the audio. */
  const playFrom = React.useCallback(
    (country: string, station: Station) => {
      request.current++
      setLoadingCountry(null)
      setCountryError('')
      const s = stateRef.current
      const same = country === s.country
      const known = same ? activeStationsRef.current : knownStations(country)
      const partial = !same || !known.length || pinned.current !== null
      // Prefer the listed object: a new one for the same stream would reconnect it.
      const target = known.find((st) => st.streamUrl === station.streamUrl) ?? station
      pinned.current = partial ? target : null
      showStations(withStation(known, target))
      const f = clampFreq(target.band, target.freq)
      const bandChanged = target.band !== s.band
      update({ country, band: target.band, freq: { ...s.freq, [target.band]: f } })
      const e = engineRef.current
      if (bandChanged || f !== s.freq[s.band]) e?.sfx(bandChanged ? 'bandClunk' : 'knobTick')
      if (bandChanged) e?.setBand(target.band)
      e?.setFrequency(f)
      if (s.volume === 0) setVolume(lastVolume)
      if (partial) void fill(country)
    },
    [update, showStations, setVolume, fill],
  )

  /** Move the dial by whole steps of the current band. */
  const nudgeFreq = React.useCallback(
    (steps: number) => {
      const s = stateRef.current
      setFreq(s.freq[s.band] + steps * BAND_RANGE[s.band].step)
    },
    [setFreq],
  )

  const nudgeVolume = React.useCallback(
    (delta: number) => setVolume(stateRef.current.volume + delta),
    [setVolume],
  )

  /** Stable, allocation-free per-frame read of the engine's levels (no React state). */
  const readVisual = React.useCallback((out: Levels): VisualSource => {
    const e = engineRef.current
    if (e) return e.readVisual(out)
    out.level = out.bass = out.mid = out.treble = 0
    return 'none'
  }, [])

  const tick = React.useCallback(() => engineRef.current?.sfx('knobTick'), [])

  /**
   * Put the dial on a station: switches band if needed (band clunk, else a knob tick) and moves
   * that band's dial to the station. Never changes power.
   */
  const tuneTo = React.useCallback(
    (station: Station) => {
      const s = stateRef.current
      const f = clampFreq(station.band, station.freq)
      const e = engineRef.current
      const bandChanged = station.band !== s.band
      if (!bandChanged && f === s.freq[s.band]) return
      update({ band: station.band, freq: { ...s.freq, [station.band]: f } })
      e?.sfx(bandChanged ? 'bandClunk' : 'knobTick')
      if (bandChanged) e?.setBand(station.band)
      e?.setFrequency(f)
    },
    [update],
  )

  /** Jump to the next (dir 1) or previous (dir -1) station on the current band, wrapping. */
  const stepStation = React.useCallback(
    (dir: 1 | -1) => {
      const s = stateRef.current
      const currentStations = activeStationsRef.current
      const list = byBand(currentStations, s.band)
      if (list.length === 0) return
      const f = s.freq[s.band]
      const eps = BAND_RANGE[s.band].step / 2
      const target =
        dir === 1
          ? (list.find((st) => st.freq > f + eps) ?? list[0])
          : (list.findLast((st) => st.freq < f - eps) ?? list[list.length - 1])
      tuneTo(target)
    },
    [tuneTo],
  )
  const nextStation = React.useCallback(() => stepStation(1), [stepStation])
  const prevStation = React.useCallback(() => stepStation(-1), [stepStation])

  return {
    ...state,
    tuning,
    country: state.country,
    stations: stationsList,
    loadingCountry,
    countryError,
    setCountry,
    playFrom,
    sleepAt,
    setSleep,
    setPower,
    togglePower,
    setBand,
    toggleBand,
    setFreq,
    setVolume,
    setTone,
    setLoudness,
    nudgeFreq,
    nudgeVolume,
    tick,
    readVisual,
    tuneTo,
    nextStation,
    prevStation,
  }
}

export type Radio = ReturnType<typeof useRadio>
