import * as React from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRadio, type Radio } from '../hooks/useRadio'
import { BAND_RANGE } from '../types'
import {
  BUNDLED_COUNTRIES,
  fetchCountryStations,
  knownStations,
  searchBundled,
  searchWorld,
  withStation,
} from './countries'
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

describe('knownStations', () => {
  it('returns bundled, else a cache of any age, else []', () => {
    expect(knownStations('np')).toBe(BUNDLED_COUNTRIES.find((c) => c.code === 'NP')!.stations)
    expect(knownStations('FR')).toEqual([])
    cache(0)
    expect(knownStations('fr')).toEqual([saved])
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('withStation', () => {
  const st = (id: string, band: 'FM' | 'AM', freq: number) => ({ id, name: id, band, freq, streamUrl: `https://x/${id}` })
  it('keeps the newcomer and clears its stream and spot', () => {
    const list = [st('near', 'FM', 90.4), st('edge', 'FM', 90.5), st('am', 'AM', 600), st('old', 'FM', 100)]
    const next = { ...st('new', 'FM', 90.1), streamUrl: 'https://x/old' }
    const result = withStation(list, next)
    expect(result.map((s) => s.id)).toEqual(['new', 'edge', 'am'])
    expect(result[0]).toBe(next)
  })
  it('uses 20 kHz on AM and renames a colliding id', () => {
    const list = [st('a', 'AM', 610), st('b', 'AM', 620)]
    expect(withStation(list, { ...st('b', 'AM', 600), streamUrl: 'https://x/n' }).map((s) => s.id)).toEqual(['b', 'b-b'])
  })
})

describe('searchBundled', () => {
  it('matches, puts name prefixes first and caps at 20', () => {
    expect(searchBundled('  ')).toEqual([])
    const found = searchBundled('Radio')
    expect(found).toHaveLength(20)
    expect(found[0].station.name.toLowerCase().startsWith('radio')).toBe(true)
    const { city } = BUNDLED_COUNTRIES.flatMap((c) => c.stations).find((s) => s.city)!
    expect(searchBundled(city!).length).toBeGreaterThan(0)
  })
})

describe('searchWorld', () => {
  const hit = (name: string, countrycode: string, path = name) => ({ name, countrycode, url: `https://example.com/${path}` })

  it('filters, de-duplicates per country and places stations on a band', async () => {
    fetchMock.mockImplementation(async () =>
      ok([
        hit('Hits 91.2 FM', 'FR', 'a'),
        hit('Hits', 'FR', 'b'),
        hit('Hits', 'BR', 'c'),
        hit('Nowhere', 'XX'),
        { name: 'Insecure', countrycode: 'FR', url: 'http://example.com/i' },
        hit('Playlist', 'FR', 'p.m3u8'),
      ]),
    )
    const found = await searchWorld('hi ts')
    expect(found.map((f) => [f.country, f.station.name, f.station.band])).toEqual([
      ['FR', 'Hits', 'FM'],
      ['BR', 'Hits', 'AM'],
    ])
    expect(found[0].station.freq).toBe(91.2)
    expect(found[1].station.freq % 10).toBe(0)
    expect(found[1].station.freq).toBeGreaterThanOrEqual(530)
    expect(found[1].station.freq).toBeLessThanOrEqual(1600)
    expect(await searchWorld('hi ts')).toEqual(found)
    expect(fetchMock.mock.calls[0][0]).toContain('name=hi%20ts&is_https=true')
  })
  it('rejects when both mirrors fail', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    await expect(searchWorld('x')).rejects.toThrow('offline')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('an abort rejects without trying the next mirror', async () => {
    fetchMock.mockImplementation(
      (_, init) => new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))),
    )
    const controller = new AbortController()
    const search = searchWorld('x', controller.signal)
    controller.abort()
    await expect(search).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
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
