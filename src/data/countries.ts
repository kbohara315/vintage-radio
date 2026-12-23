import { BAND_RANGE, type Station } from '../types'
import bundledCountriesData from './countries.json'
import { dialFreq, nameKey } from './stationName'
import worldCountriesData from './world-countries.json'

export type Continent = 'Asia' | 'Europe' | 'Africa' | 'North America' | 'South America' | 'Oceania' | 'Antarctica'

export interface WorldCountry {
  code: string
  name: string
  flag: string
  continent: Continent
  stationCount: number
}

export interface CountryData {
  code: string
  name: string
  flag: string
  region?: string
  continent?: Continent
  stations: Station[]
}

export const WORLD_COUNTRIES: WorldCountry[] = worldCountriesData as WorldCountry[]
export const BUNDLED_COUNTRIES: CountryData[] = bundledCountriesData as CountryData[]
// Backwards compatible export
export const COUNTRIES: CountryData[] = BUNDLED_COUNTRIES

export const CONTINENTS: Continent[] = [
  'Asia',
  'Europe',
  'Africa',
  'North America',
  'South America',
  'Oceania',
]

export const DEFAULT_COUNTRY = 'NP'

export function getCountryMeta(code: string): WorldCountry {
  const upper = code.toUpperCase()
  return (
    WORLD_COUNTRIES.find((c) => c.code === upper) ?? {
      code: 'NP',
      name: 'Nepal',
      flag: '🇳🇵',
      continent: 'Asia',
      stationCount: 146,
    }
  )
}

export function getCountry(code: string): CountryData {
  const upper = code.toUpperCase()
  const bundled = BUNDLED_COUNTRIES.find((c) => c.code === upper)
  if (bundled) return bundled
  const meta = getCountryMeta(upper)
  return {
    code: meta.code,
    name: meta.name,
    flag: meta.flag,
    continent: meta.continent,
    stations: [],
  }
}

const CACHE_PREFIX = 'vintage-radio:stations:'

type Raw = Record<string, any>

/** Playable rows only (https, no HLS), one per name and stream in each country, with `url` settled. */
function playable(raw: Raw[]): Raw[] {
  const seen = new Set<string>()
  const valid: Raw[] = []

  for (const s of raw) {
    if (typeof s?.name !== 'string' || !s.name.trim()) continue
    const url = s.url_resolved || s.url || ''
    if (typeof url !== 'string' || !url.startsWith('https://') || url.includes('.m3u8')) continue
    const key = `${s.countrycode ?? ''} ${nameKey(s.name) || s.name.toLowerCase()}`
    const streamKey = url.replace(/^https?:\/\//, '').replace(/[?;&].*$/, '')
    if (seen.has(key) || seen.has(streamKey)) continue
    seen.add(key)
    seen.add(streamKey)
    valid.push({ ...s, url })
  }
  return valid
}

/** Everything about a row except where it sits on the dial. */
function toItem(s: Raw) {
  const parsed = dialFreq(s.name)
  let name: string = s.name.trim()
  if (parsed) name = name.replace(parsed.token, ' ').replace(/\s+/g, ' ').trim()
  name = name.replace(/\(\s*\)/g, '').replace(/\[\s*\]/g, '').replace(/\s+/g, ' ').trim()
  return {
    name: name || (s.name.trim() as string),
    city: (s.state || undefined) as string | undefined,
    genre: (s.tags?.split(',')[0]?.trim() || undefined) as string | undefined,
    streamUrl: s.url as string,
    analyser: true,
    sourceUrl: (/^https?:\/\//.test(s.homepage) ? s.homepage : undefined) as string | undefined,
    parsedFreq: parsed?.freq ?? null,
  }
}

const byDial = (a: Station, b: Station) => (a.band === b.band ? a.freq - b.freq : a.band === 'AM' ? 1 : -1)

function formatRawStations(raw: Raw[], countryCode: string): Station[] {
  const valid = playable(raw)

  const fmFrequencies = [88.5, 90.1, 91.8, 93.5, 95.2, 96.9, 98.6, 100.3, 102.0, 103.7, 105.4, 107.1]
  const fm: Station[] = []
  const remaining: Array<Omit<Station, 'band' | 'freq' | 'id'> & { parsedFreq: number | null }> = []

  for (const s of valid) {
    const item = toItem(s)
    const parsed = item.parsedFreq
    if (parsed !== null && fm.length < 10 && !fm.some((o) => Math.abs(o.freq - parsed) < 0.4)) {
      fm.push({
        id: '',
        ...item,
        band: 'FM',
        freq: parsed,
      })
    } else {
      remaining.push(item)
    }
  }

  for (const targetFreq of fmFrequencies) {
    if (fm.length >= 10 || remaining.length === 0) break
    if (fm.some((o) => Math.abs(o.freq - targetFreq) < 0.4)) continue
    const next = remaining.shift()!
    fm.push({
      id: '',
      ...next,
      band: 'FM',
      freq: targetFreq,
    })
  }

  const amItems = remaining.slice(0, 4)
  const nAm = amItems.length
  const am: Station[] = amItems.map((e, i) => {
    const f = nAm === 1 ? 1050 : 580 + (i * (1540 - 580)) / (nAm - 1)
    return {
      id: '',
      ...e,
      band: 'AM',
      freq: Math.round(f / 10) * 10,
    }
  })

  const all = [...fm, ...am].sort(byDial)
  return all.map((s, idx) => ({
    ...s,
    id: `${countryCode.toLowerCase()}-${s.band.toLowerCase()}-${idx + 1}`,
  }))
}

const CACHE_TTL = 24 * 60 * 60 * 1000
const MIRRORS = ['de1.api.radio-browser.info', 'fi1.api.radio-browser.info']

export function isStation(s: unknown): s is Station {
  if (!s || typeof s !== 'object') return false
  const v = s as Record<string, unknown>
  return (
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    (v.band === 'FM' || v.band === 'AM') &&
    Number.isFinite(v.freq) &&
    typeof v.streamUrl === 'string' &&
    v.streamUrl.startsWith('https://')
  )
}

/** Cached stations. Anything but a well-formed, recent entry is stale: usable only as a fallback. */
function readCache(code: string): { stations: Station[]; fresh: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(`${CACHE_PREFIX}${code}`) ?? 'null')
    const list: unknown = Array.isArray(raw) ? raw : raw?.stations
    if (Array.isArray(list)) {
      const stations = list.filter(isStation)
      const age = Date.now() - raw.at
      const fresh = stations.length > 0 && stations.length === list.length && age >= 0 && age < CACHE_TTL
      return { stations, fresh }
    }
  } catch {
    // unreadable storage or bad JSON
  }
  return { stations: [], fresh: false }
}

/** What is at hand without waiting: bundled, else cached at any age, else []. */
export function knownStations(code: string): Station[] {
  const upper = code.toUpperCase()
  const bundled = BUNDLED_COUNTRIES.find((c) => c.code === upper)
  return bundled?.stations.length ? bundled.stations : readCache(upper).stations
}

/** `list` with `station` in it, clearing its stream and its spot on the dial. */
export function withStation(list: readonly Station[], station: Station): Station[] {
  // In tenths of MHz / kHz, rounded: 90.5 - 90.1 is a hair under 0.4.
  const [scale, gap] = station.band === 'FM' ? [10, 4] : [1, 20]
  const others = list
    .filter(
      (s) =>
        s.streamUrl !== station.streamUrl &&
        (s.band !== station.band || Math.round(Math.abs(s.freq - station.freq) * scale) >= gap),
    )
    // Positional ids from another list can collide with the newcomer's.
    .map((s) => (s.id === station.id ? { ...s, id: `${s.id}-b` } : s))
  return [...others, station].sort(byDial)
}

export interface Found {
  country: string
  station: Station
}

/** Instant search of the bundled countries, name-prefix matches first. */
export function searchBundled(query: string): Found[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const first: Found[] = []
  const rest: Found[] = []
  for (const c of BUNDLED_COUNTRIES) {
    for (const station of c.stations) {
      const name = station.name.toLowerCase()
      if (name.startsWith(q)) first.push({ country: c.code, station })
      else if ([name, station.city, station.genre].some((v) => v?.toLowerCase().includes(q))) {
        rest.push({ country: c.code, station })
      }
    }
  }
  return [...first, ...rest].slice(0, 20)
}

/** FNV-1a: a stable id and AM spot for a station that has neither. */
function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return h >>> 0
}

function toFound(s: Raw): Found {
  const { parsedFreq, ...item } = toItem(s)
  const h = hash(item.streamUrl)
  const { min, max, step } = BAND_RANGE.AM
  return {
    country: s.countrycode,
    station: {
      id: `world-${h.toString(36)}`,
      ...item,
      band: parsedFreq === null ? 'AM' : 'FM',
      freq: parsedFreq ?? min + (h % ((max - min) / step + 1)) * step,
    },
  }
}

/** Search Radio Browser by name, optionally in one country. Rejects if every mirror fails or on abort. */
export async function searchWorld(query: string, signal?: AbortSignal, country?: string): Promise<Found[]> {
  const params = `name=${encodeURIComponent(query.trim())}${country ? `&countrycode=${country}` : ''}`
  let failure: unknown
  for (const host of MIRRORS) {
    signal?.throwIfAborted()
    // Not AbortSignal.any: iOS below 17.4 lacks it.
    const request = new AbortController()
    const abort = () => request.abort(signal?.reason)
    const timer = setTimeout(() => request.abort(new DOMException('Timed out', 'TimeoutError')), 8000)
    signal?.addEventListener('abort', abort)
    try {
      const url = `https://${host}/json/stations/search?${params}&is_https=true&hidebroken=true&order=votes&reverse=true&limit=30`
      const res = await fetch(url, { headers: { 'User-Agent': 'radio-nepal/0.1' }, signal: request.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const rows: Raw[] = await res.json()
      return playable(rows)
        .filter((s) => WORLD_COUNTRIES.some((c) => c.code === s.countrycode))
        .map(toFound)
    } catch (err) {
      signal?.throwIfAborted()
      failure = err
      console.warn(`Failed to search stations on ${host}:`, err)
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }
  throw failure
}

/** Stations for a country, or [] if none could be loaded. */
export async function fetchCountryStations(countryCode: string): Promise<Station[]> {
  const code = countryCode.toUpperCase()
  // 1. Check bundled
  const bundled = BUNDLED_COUNTRIES.find((c) => c.code === code)
  if (bundled && bundled.stations.length > 0) {
    return bundled.stations
  }

  // 2. Check localStorage cache
  const cached = readCache(code)
  if (cached.fresh) return cached.stations

  // 3. Fetch live from Radio Browser
  for (const host of MIRRORS) {
    try {
      const url = `https://${host}/json/stations/search?countrycode=${code}&is_https=true&hidebroken=true&order=votes&reverse=true&limit=25`
      const res = await fetch(url, {
        headers: { 'User-Agent': 'radio-nepal/0.1' },
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const stations = formatRawStations(await res.json(), code)
      if (stations.length > 0) {
        try {
          localStorage.setItem(`${CACHE_PREFIX}${code}`, JSON.stringify({ at: Date.now(), stations }))
        } catch {
          // quota exceeded or disabled
        }
        return stations
      }
    } catch (err) {
      console.warn(`Failed to fetch stations for ${code} from ${host}:`, err)
    }
  }

  return cached.stations
}
