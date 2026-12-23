import { useSyncExternalStore } from 'react'
import { BAND_RANGE, type Station } from '../types'
import { isStation, WORLD_COUNTRIES, type Found } from './countries'

export type Saved = Found

const KEY = 'vintage-radio:saved'
const listeners = new Set<() => void>()
let current: Saved[] | null = null

const optionalText = (v: unknown) => v === undefined || typeof v === 'string'

function isSavedEntry(v: unknown): v is Saved {
  const { country, station } = (v ?? {}) as Partial<Saved>
  if (!isStation(station) || !WORLD_COUNTRIES.some((c) => c.code === country)) return false
  const { min, max } = BAND_RANGE[station.band]
  return (
    station.freq >= min &&
    station.freq <= max &&
    optionalText(station.city) &&
    optionalText(station.genre) &&
    // It becomes a link in the credits.
    (station.sourceUrl === undefined || /^https?:\/\//.test(String(station.sourceUrl)))
  )
}

function parse(text: string | null): Saved[] {
  try {
    const list: unknown = JSON.parse(text ?? '[]')
    return Array.isArray(list) ? list.filter(isSavedEntry) : []
  } catch {
    return []
  }
}

function snapshot(): Saved[] {
  if (current) return current
  try {
    current = parse(localStorage.getItem(KEY))
  } catch {
    current = [] // storage blocked: saved for this visit only
  }
  return current
}

const emit = () => listeners.forEach((l) => l())

function onStorage(e: StorageEvent) {
  // A null key means the other tab cleared everything.
  if (e.key !== KEY && e.key !== null) return
  current = parse(e.newValue)
  emit()
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    window.addEventListener('storage', onStorage)
    try {
      // Another tab may have written while nothing was listening.
      current = parse(localStorage.getItem(KEY))
    } catch {
      // storage blocked: keep what is in memory
    }
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('storage', onStorage)
  }
}

function toggle(country: string, station: Station) {
  const list = snapshot()
  const rest = list.filter((e) => e.station.streamUrl !== station.streamUrl)
  current = rest.length < list.length ? rest : [{ country, station }, ...list]
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // quota exceeded or disabled
  }
  emit()
}

export function useSaved(): {
  saved: Saved[]
  isSaved(s: Station | null | undefined): boolean
  toggle(country: string, s: Station): void
} {
  const saved = useSyncExternalStore(subscribe, snapshot, snapshot)
  return { saved, isSaved: (s) => !!s && saved.some((e) => e.station.streamUrl === s.streamUrl), toggle }
}
