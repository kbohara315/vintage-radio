import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Station } from '../types'

const KEY = 'vintage-radio:saved'
const station = (name: string): Station => ({ id: name, name, band: 'FM', freq: 90, streamUrl: `https://x/${name}` })

let store: Map<string, string>
let onStorage: (e: { key: string | null; newValue: string | null }) => void
const changed = vi.fn()

/** A fresh store, with the hook reduced to "subscribe, then read". */
async function load() {
  vi.resetModules()
  vi.doMock('react', () => ({
    useSyncExternalStore: (subscribe: (l: () => void) => void, get: () => unknown) => (subscribe(changed), get()),
  }))
  return (await import('./saved')).useSaved
}
const names = (saved: { station: Station }[]) => saved.map((e) => e.station.name)

beforeEach(() => {
  store = new Map()
  changed.mockReset()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  })
  vi.stubGlobal('window', {
    addEventListener: (_: string, l: typeof onStorage) => void (onStorage = l),
    removeEventListener: () => {},
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('react')
})

describe('useSaved', () => {
  it('saves newest first, persists and unsaves by stream', async () => {
    const useSaved = await load()
    useSaved().toggle('NP', station('a'))
    useSaved().toggle('FR', station('b'))
    expect(names(useSaved().saved)).toEqual(['b', 'a'])
    expect(useSaved().isSaved({ ...station('a'), id: 'moved' })).toBe(true)
    expect(useSaved().isSaved(null)).toBe(false)
    expect(changed).toHaveBeenCalled()
    useSaved().toggle('NP', station('a'))
    expect(names((await load())().saved)).toEqual(['b'])
  })
  it('drops entries it cannot trust', async () => {
    const good = { country: 'NP', station: station('ok') }
    const bad = [
      null,
      { country: 'XX', station: station('country') },
      { country: 'NP', station: { ...station('http'), streamUrl: 'http://x' } },
      { country: 'NP', station: { ...station('freq'), freq: 500 } },
      { country: 'NP', station: { ...station('band'), band: 'SW' } },
      { country: 'NP', station: { ...station('city'), city: {} } },
      { country: 'NP', station: { ...station('link'), sourceUrl: 'javascript:alert(1)' } },
    ]
    store.set(KEY, JSON.stringify([...bad, good]))
    expect((await load())().saved).toEqual([good])
    store.set(KEY, '{oops')
    expect((await load())().saved).toEqual([])
  })
  it('works without storage', async () => {
    const blocked = () => {
      throw new Error('denied')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    const useSaved = await load()
    useSaved().toggle('NP', station('a'))
    expect(names(useSaved().saved)).toEqual(['a'])
  })
  it('follows another tab', async () => {
    const useSaved = await load()
    expect(useSaved().saved).toEqual([])
    onStorage({ key: KEY, newValue: JSON.stringify([{ country: 'NP', station: station('z') }]) })
    expect(names(useSaved().saved)).toEqual(['z'])
    onStorage({ key: null, newValue: null })
    expect(useSaved().saved).toEqual([])
  })
})
