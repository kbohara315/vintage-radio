import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUNDLED_COUNTRIES } from './countries'
import { readLink, resolveLink, stationLink } from './share'

const fetchMock = vi.fn<(url: string) => Promise<Response>>()
const ok = (rows: unknown) => new Response(JSON.stringify(rows))
const row = (name: string, countrycode = 'FR') => ({ name, countrycode, url: `https://example.com/${encodeURIComponent(name)}` })

beforeEach(() => {
  vi.stubGlobal('location', { origin: 'https://radio.example', pathname: '/app/' })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('stationLink / readLink', () => {
  it('round-trips a name', () => {
    const station = { id: '1', name: 'Hits / रेडियो #1', band: 'FM' as const, freq: 90, streamUrl: 'https://x/secret' }
    const link = stationLink('NP', station)
    expect(link.startsWith('https://radio.example/app/#/NP/')).toBe(true)
    expect(link).not.toContain('secret')
    expect(readLink(link.slice(link.indexOf('#')))).toEqual({ country: 'NP', name: station.name })
  })
  it.each(['', '#/', '#/XX/a', '#/NP/', '#/NP/%20', '#/NP/%zz', '#section'])('rejects %j', (hash) => {
    expect(readLink(hash)).toBeNull()
  })
  it('caps the length', () => {
    expect(readLink(`#/np/${'a'.repeat(500)}`)!.name).toHaveLength(120)
  })
})

describe('resolveLink', () => {
  it('finds a bundled station without the network', async () => {
    const station = BUNDLED_COUNTRIES.find((c) => c.code === 'NP')!.stations[0]
    expect((await resolveLink({ country: 'NP', name: station.name.toUpperCase() }))?.station).toBe(station)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it("loads the country's list, then searches that country", async () => {
    fetchMock.mockResolvedValueOnce(ok([row('Other')])).mockResolvedValueOnce(ok([{ ...row('Wanted', 'BR'), url: 'https://example.com/br' }, row('Wanted')]))
    expect((await resolveLink({ country: 'FR', name: 'wanted' }))?.country).toBe('FR')
    expect(fetchMock.mock.calls[1][0]).toContain('name=wanted&countrycode=FR')
  })
  it('gives null when nothing loads', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    expect(await resolveLink({ country: 'FR', name: 'wanted' })).toBeNull()
  })
})
