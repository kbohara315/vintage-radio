import * as React from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRadio, type Radio } from '../hooks/useRadio'
import { BAND_RANGE } from '../types'
import { BUNDLED_COUNTRIES, fetchCountryStations } from './countries'
import { dialFreq, nameKey } from './stationName'

const KEY = 'vintage-radio:stations:FR'
const DAY = 24 * 60 * 60 * 1000
const row = (name: string) => ({ name, url: `https://example.com/${encodeURIComponent(name)}` })
const ok = (rows: unknown) => new Response(JSON.stringify(rows))
const saved = { id: 'fr-fm-1', name: 'Saved', band: 'FM', freq: 90, streamUrl: 'https://example.com/saved' }

let store: Map<string, string>
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const cache = (at: number) => store.set(KEY, JSON.stringify({ at, stations: [saved] }))
const names = async () => (await fetchCountryStations('FR')).map((s) => s.name)

beforeEach(() => {
  store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  })
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('dialFreq', () => {
  it.each([
    ['90s DANCE', null],
    ['1000 Oldies', null],
    ['Radio 1', null],
    ['Massa FM 101,1', 101.1],
    ['Jovem pan 95,9 FM', 95.9],
    ['Energy 100 FM', 100],
  ])('%s', (name, freq) => {
    expect(dialFreq(name)?.freq ?? null).toBe(freq)
  })
  it('takes the unit that follows into the token', () => {
    expect(dialFreq('Energy 100 FM')?.token).toBe('100 FM')
  })
})

describe('nameKey', () => {
  it('keeps distinct names apart and ignores the frequency', () => {
    expect(nameKey('Radio 1')).not.toBe(nameKey('Radio 2'))
    expect(nameKey('Европа FM')).not.toBe(nameKey('Ретро FM'))
    expect(nameKey('Hits FM 91.2')).toBe(nameKey('Hits FM'))
    expect(nameKey('रेडियो नेपाल')).toBe('रेडियोनेपाल')
  })
})

describe('fetchCountryStations', () => {
  it('uses a fresh cache', async () => {
    cache(Date.now())
    expect(await names()).toEqual(['Saved'])
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it.each([
    ['an expired entry', () => cache(Date.now() - DAY - 1)],
    ['the old array format', () => void store.set(KEY, JSON.stringify([saved]))],
  ])('refetches %s', async (_, seed) => {
    seed()
    fetchMock.mockResolvedValue(ok([{ url: 'https://example.com/nameless' }, null, row('New')]))
    expect(await names()).toEqual(['New'])
    expect(JSON.parse(store.get(KEY)!).stations[0].streamUrl).toBe(row('New').url)
  })
  it('keeps the stale list when both mirrors fail', async () => {
    cache(Date.now() - DAY - 1)
    fetchMock.mockRejectedValue(new Error('offline'))
    expect(await names()).toEqual(['Saved'])
  })
  it('falls through to the second mirror', async () => {
    fetchMock.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(ok([row('New')]))
    expect(await names()).toEqual(['New'])
    expect(fetchMock.mock.calls[1][0]).toContain('//fi1.')
  })
  it('returns [] when both mirrors fail and ignores a malformed cache', async () => {
    store.set(KEY, '{"at":1,"stations":[null,{"name":1}]}')
    fetchMock.mockRejectedValue(new Error('offline'))
    expect(await names()).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

it('an older setCountry result loses to a newer one', async () => {
  const pending: ((res: Response) => void)[] = []
  fetchMock.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
  let radio!: Radio
  renderToString(React.createElement(() => ((radio = useRadio()), null)))
  const older = radio.setCountry('FR')
  const newer = radio.setCountry('BR')
  pending[1](ok([row('Brazil')]))
  expect(await newer).toBe(true)
  pending[0](ok([row('France')]))
  expect(await older).toBe(false)
})

it('bundled countries.json is well formed', () => {
  const stations = BUNDLED_COUNTRIES.flatMap((c) => c.stations)
  for (const s of stations) {
    expect(['FM', 'AM'], s.id).toContain(s.band)
    expect(s.freq, s.id).toBeGreaterThanOrEqual(BAND_RANGE[s.band].min)
    expect(s.freq, s.id).toBeLessThanOrEqual(BAND_RANGE[s.band].max)
    expect(s.streamUrl.startsWith('https://'), s.id).toBe(true)
  }
  expect(new Set(stations.map((s) => s.id)).size).toBe(stations.length)
})
