import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import {
  CONTINENTS,
  WORLD_COUNTRIES,
  getCountryMeta,
  searchBundled,
  searchWorld,
  type Found,
} from '../data/countries'
import type { useSaved } from '../data/saved'
import type { Radio } from '../hooks/useRadio'
import type { Station } from '../types'
import { formatFreq } from './OnAirCard'
import './directory.css'

export type Page = 'Saved' | 'Stations' | 'Countries'
type SavedStore = ReturnType<typeof useSaved>
interface Props {
  radio: Radio
  page: Page
  onPage: (page: Page | null) => void
  tuned: Station | null
  saved: SavedStore
}

// Both queries are repeated in directory.css.
const PHONE = '(max-width: 600px) and (orientation: portrait)'
const STILL = '(prefers-reduced-motion: reduce)'
const matches = (query: string) => window.matchMedia(query).matches

/** The modal dialog: a bottom sheet with drag-to-dismiss on phones, a fading dialog elsewhere. */
function useSheet(onClosed: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  const motion = useRef({ y: 0, frame: 0, timer: 0, closing: false })
  const drag = useRef<{ id: number; start: number; from: number; active: boolean; trail: [number, number][] } | null>(null)
  const pressedBackdrop = useRef(false)

  function place(y: number) {
    const dialog = ref.current!
    motion.current.y = y
    dialog.style.transform = y ? `translate3d(0, ${y}px, 0)` : ''
    dialog.style.setProperty('--dim', String(1 - Math.min(1, Math.max(0, y / dialog.offsetHeight))))
  }

  /** Critically damped, response 0.3 s, starting at `velocity` px/s. `done` marks a way out. */
  function spring(to: number, velocity: number, done?: () => void) {
    const m = motion.current
    cancelAnimationFrame(m.frame)
    m.frame = 0
    if (matches(STILL)) {
      place(to)
      done?.()
      return
    }
    const w = (2 * Math.PI) / 0.3
    const a = m.y - to
    const b = velocity + w * a
    const began = performance.now()
    const step = (now: number) => {
      const t = Math.max(0, now - began) / 1000
      const decay = Math.exp(-w * t)
      const x = (a + b * t) * decay
      if ((Math.abs(x) < 0.5 && Math.abs(b * decay - w * x) < 20) || (done && x >= 0)) {
        m.frame = 0
        place(to)
        done?.()
      } else {
        place(to + x)
        m.frame = requestAnimationFrame(step)
      }
    }
    m.frame = requestAnimationFrame(step)
  }

  function dismiss(velocity = 0) {
    const m = motion.current
    const dialog = ref.current!
    if (m.closing) return
    m.closing = true
    if (matches(PHONE) && !matches(STILL)) spring(dialog.offsetHeight, velocity, onClosed)
    else {
      delete dialog.dataset.shown
      m.timer = window.setTimeout(onClosed, 130)
    }
  }

  // Layout effect: close() must run while the dialog is still attached, so focus returns to the opener.
  useLayoutEffect(() => {
    const dialog = ref.current!
    const m = motion.current
    dialog.showModal()
    if (matches(PHONE) && !matches(STILL)) {
      place(dialog.offsetHeight)
      spring(0, 0)
    } else dialog.getBoundingClientRect() // gives the fade a state to start from
    dialog.dataset.shown = ''
    return () => {
      cancelAnimationFrame(m.frame)
      clearTimeout(m.timer)
      m.closing = false
      dialog.close()
    }
  }, [])

  function release(e: PointerEvent, cancelled: boolean) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (!d.active) return
    const recent = d.trail.filter(([time]) => e.timeStamp - time < 100)
    const [first, last] = [recent[0], recent[recent.length - 1]]
    const velocity = !cancelled && recent.length > 1 && last[0] > first[0] ? ((last[1] - first[1]) / (last[0] - first[0])) * 1000 : 0
    // Judge where a flick would coast to (deceleration 0.998), not where the finger left it.
    if (!cancelled && motion.current.y + velocity * 0.499 > ref.current!.offsetHeight / 2) dismiss(velocity)
    else if (!motion.current.closing) spring(0, velocity)
  }

  const handle = {
    onPointerDown(e: PointerEvent) {
      if (!e.isPrimary || e.button || !matches(PHONE)) return
      // Catches the sheet mid-flight, including on its way out.
      const m = motion.current
      const caught = m.frame !== 0 || m.closing
      cancelAnimationFrame(m.frame)
      clearTimeout(m.timer)
      m.frame = 0
      m.closing = false
      ref.current!.dataset.shown = ''
      drag.current = { id: e.pointerId, start: e.clientY, from: m.y, active: caught, trail: [] }
    },
    onPointerMove(e: PointerEvent) {
      const d = drag.current
      if (!d || d.id !== e.pointerId || !e.buttons || motion.current.closing) return
      if (!d.active) {
        const moved = e.clientY - d.start
        if (Math.abs(moved) < 10) return
        d.active = true
        d.start += Math.sign(moved) * 10
      }
      // Not captured on pointer down, so that a plain tap still clicks the header's buttons.
      e.currentTarget.setPointerCapture(e.pointerId)
      const y = d.from + e.clientY - d.start
      const height = ref.current!.offsetHeight
      place(y < 0 ? (y * height * 0.55) / (height - 0.55 * y) : y)
      d.trail.push([e.timeStamp, motion.current.y])
      if (d.trail.length > 8) d.trail.shift()
    },
    onPointerUp: (e: PointerEvent) => release(e, false),
    onPointerCancel: (e: PointerEvent) => release(e, true),
  }

  const dialog = {
    ref,
    onCancel(e: { preventDefault(): void }) {
      e.preventDefault()
      dismiss()
    },
    // The browser may close it regardless (a second Esc).
    onClose() {
      if (ref.current && !ref.current.open) onClosed()
    },
    onPointerDown(e: PointerEvent) {
      pressedBackdrop.current = e.target === e.currentTarget
    },
    onClick(e: { target: EventTarget; currentTarget: EventTarget }) {
      if (pressedBackdrop.current && e.target === e.currentTarget) dismiss()
    },
  }

  return { dialog, handle, dismiss }
}

interface RowProps {
  lead: string
  name: string
  detail: string
  current: boolean
  playing: boolean
  saved: boolean
  onPlay: () => void
  onSave: () => void
}

function Row({ lead, name, detail, current, playing, saved, onPlay, onSave }: RowProps) {
  return (
    <li className="station-row" data-current={current}>
      <button className="row-play" aria-current={current} onClick={onPlay}>
        <span className="lead">{lead}</span>
        <strong>
          {name}
          <small>{detail}</small>
        </strong>
        {current && playing && (
          <span className="levels" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        )}
      </button>
      <button className="star" aria-pressed={saved} aria-label={'Save ' + name} title="Save" onClick={onSave}>
        {saved ? '★' : '☆'}
      </button>
    </li>
  )
}

/** Mounted per visit to the tab, so a station unsaved by mistake stays put to be saved again. */
function SavedList({ saved, row }: { saved: SavedStore; row: (found: Found) => ReactNode }) {
  const [kept] = useState(saved.saved)
  const added = saved.saved.filter((s) => !kept.some((k) => k.station.streamUrl === s.station.streamUrl))
  const list = [...added, ...kept]
  if (!list.length) {
    return <p>No saved stations yet. Tap the ☆ beside any station and it will wait for you here.</p>
  }
  return <ul>{list.map(row)}</ul>
}

export function Directory({ radio, page, onPage, tuned, saved }: Props) {
  const sheet = useSheet(() => onPage(null))
  const [filter, setFilter] = useState('')
  const [region, setRegion] = useState('')
  const [error, setError] = useState('')
  const [remote, setRemote] = useState<{ q: string; found: Found[]; failed: boolean } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const country = getCountryMeta(radio.country)
  const q = filter.trim().toLowerCase()

  const worldQuery = page === 'Stations' && q.length >= 2 ? q : ''
  useEffect(() => {
    if (!worldQuery) return
    const abort = new AbortController()
    const answer = (found: Found[], failed: boolean) => {
      if (!abort.signal.aborted) setRemote({ q: worldQuery, found, failed })
    }
    const timer = setTimeout(() => {
      searchWorld(worldQuery, abort.signal).then(
        (found) => answer(found, false),
        () => answer([], true),
      )
    }, 300)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [worldQuery, attempt])

  const answered = worldQuery && remote?.q === worldQuery ? remote : null
  const searching = !!worldQuery && !answered
  const stations = radio.stations.filter((s) =>
    [s.name, s.freq, s.band, s.city, s.genre].join(' ').toLowerCase().includes(q),
  )
  const seen = new Set(stations.map((s) => s.streamUrl))
  const world = (page === 'Stations' && q ? [...searchBundled(q), ...(answered?.found ?? [])] : []).filter(
    ({ station }) => !seen.has(station.streamUrl) && seen.add(station.streamUrl),
  )
  const countries = WORLD_COUNTRIES.filter(
    (c) =>
      (!region || c.continent === region) &&
      (q
        ? c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q || c.continent.toLowerCase().includes(q)
        : c.stationCount > 0 || c.code === country.code),
  ).sort((a, b) => Number(b.code === country.code) - Number(a.code === country.code))

  function change(next: Page) {
    setFilter('')
    setRegion('')
    setError('')
    onPage(next)
  }
  async function select(code: string) {
    setError('')
    const ready = await radio.setCountry(code)
    if (!sheet.dialog.ref.current?.open) return
    if (ready) change('Stations')
    else setError('Could not load stations. Try again or choose another country.')
  }
  // Must reach playFrom inside the tap, or the browser refuses to start the audio.
  function play(code: string, station: Station) {
    radio.playFrom(code, station)
    sheet.dismiss()
  }
  function searchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || !q) return
    e.preventDefault()
    sheet.dialog.ref.current!.querySelector<HTMLButtonElement>('.directory-list .row-play')?.click()
  }

  function row(code: string, station: Station, lead: string, detail: string) {
    return (
      <Row
        key={station.streamUrl}
        lead={lead}
        name={station.name}
        detail={detail}
        current={tuned?.streamUrl === station.streamUrl}
        playing={radio.power}
        saved={saved.isSaved(station)}
        onPlay={() => play(code, station)}
        onSave={() => saved.toggle(code, station)}
      />
    )
  }
  function foreignRow({ country: code, station }: Found, extra?: string) {
    const { flag, name } = getCountryMeta(code)
    return row(code, station, flag, [name, extra ?? station.city].filter(Boolean).join(' · '))
  }

  let list
  if (page === 'Saved') {
    list = <SavedList saved={saved} row={(f) => foreignRow(f, formatFreq(f.station.band, f.station.freq))} />
  } else if (radio.loadingCountry && !(page === 'Stations' && q)) {
    list = <p role="status">Loading {getCountryMeta(radio.loadingCountry).name}…</p>
  } else if (page === 'Countries') {
    list = (
      <>
        {error && <p role="alert">{error}</p>}
        {countries.map((c) => (
          <button
            key={c.code}
            className="row-play country-row"
            aria-current={c.code === country.code}
            onClick={() => select(c.code)}
          >
            <span className="lead" aria-hidden="true">
              {c.flag}
            </span>
            <strong>{c.name}</strong>
            <small>{c.continent}</small>
          </button>
        ))}
        {!countries.length && <p>No matches found.</p>}
      </>
    )
  } else {
    list = (
      <>
        {(['FM', 'AM'] as const).map((band) => {
          const onBand = stations.filter((s) => s.band === band)
          if (!onBand.length) return null
          return (
            <section key={band}>
              <h3>{band === 'AM' ? 'AM · Internet stations' : 'FM'}</h3>
              <ul>
                {onBand.map((s) =>
                  row(country.code, s, formatFreq(s.band, s.freq), [s.city, s.genre].filter(Boolean).join(' · ')),
                )}
              </ul>
            </section>
          )
        })}
        {(world.length > 0 || searching || answered?.failed) && (
          <section>
            <h3>Around the world</h3>
            <ul>{world.map((f) => foreignRow(f))}</ul>
            {searching && <p role="status">Searching…</p>}
            {answered?.failed && (
              <p role="alert">
                Could not search online.{' '}
                <button
                  className="retry"
                  onClick={() => {
                    setRemote(null)
                    setAttempt(attempt + 1)
                  }}
                >
                  Try again
                </button>
              </p>
            )}
          </section>
        )}
        {!q && radio.countryError ? (
          <p role="alert">{radio.countryError}</p>
        ) : (
          !stations.length && !world.length && !searching && !answered?.failed && <p>No matches found.</p>
        )}
      </>
    )
  }

  return (
    <dialog className="directory" aria-label="Radio directory" {...sheet.dialog}>
      <header {...sheet.handle}>
        <span className="grabber" aria-hidden="true" />
        <nav>
          {(['Saved', 'Stations', 'Countries'] as const).map((tab) => (
            <button key={tab} className="tab" aria-pressed={page === tab} onClick={() => change(tab)}>
              {tab}
            </button>
          ))}
          <button className="close" aria-label="Close" onClick={() => sheet.dismiss()}>
            ×
          </button>
        </nav>
      </header>
      {page !== 'Saved' && (
        <div className="search-row">
          <input
            type="search"
            key={page}
            placeholder={page === 'Countries' ? 'Search countries…' : 'Search stations worldwide…'}
            aria-label={page === 'Countries' ? 'Search countries' : 'Search stations worldwide'}
            enterKeyHint="go"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={searchKey}
          />
          {page === 'Countries' ? (
            <select value={region} aria-label="Continent" onChange={(e) => setRegion(e.target.value)}>
              <option value="">All regions</option>
              {CONTINENTS.map((continent) => (
                <option key={continent}>{continent}</option>
              ))}
            </select>
          ) : (
            <button
              className="change-country"
              onClick={() => change('Countries')}
              aria-label={'Change country, ' + country.name}
              title="Change country"
            >
              {country.flag} {country.name} ▾
            </button>
          )}
        </div>
      )}
      <div className="directory-list" key={page + q + region}>
        {list}
      </div>
    </dialog>
  )
}
