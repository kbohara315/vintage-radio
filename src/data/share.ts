import type { Station } from '../types'
import { fetchCountryStations, knownStations, searchWorld, WORLD_COUNTRIES, type Found } from './countries'
import { nameKey } from './stationName'

const MAX_NAME = 120

/** A link to a station: country and name only, never the stream URL. */
export function stationLink(country: string, s: Station): string {
  return `${location.origin}${location.pathname}#/${country}/${encodeURIComponent(s.name)}`
}

export function readLink(hash: string): { country: string; name: string } | null {
  const match = /^#\/([a-z]{2})\/(.+)$/i.exec(hash)
  if (!match) return null
  const country = match[1].toUpperCase()
  if (!WORLD_COUNTRIES.some((c) => c.code === country)) return null
  try {
    const name = decodeURIComponent(match[2]).trim().slice(0, MAX_NAME).trim()
    return name ? { country, name } : null
  } catch {
    return null // broken %-escape
  }
}

export async function resolveLink(link: { country: string; name: string }): Promise<Found | null> {
  const { country } = link
  const key = (name: string) => nameKey(name) || name.toLowerCase()
  const wanted = key(link.name)
  const match = (s: Station) => key(s.name.slice(0, MAX_NAME)) === wanted

  const station = knownStations(country).find(match) ?? (await fetchCountryStations(country)).find(match)
  if (station) return { country, station }
  try {
    const found = await searchWorld(link.name, undefined, country)
    return found.find((f) => f.country === country && match(f.station)) ?? null
  } catch {
    return null
  }
}
