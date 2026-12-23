import { describe, expect, it, vi } from 'vitest'
import source from '../public/sw.js?raw'

const ROOT = 'https://example.com/radio/'
const at = (path: string) => new URL(path, ROOT).href

const html = (build: string) =>
  `<script type="module" src="./assets/index-${build}.js"></script>` +
  `<link rel="stylesheet" href="./assets/index-${build}.css">` +
  `<link rel="manifest" href="manifest.json">`

/** A deploy: its page, entry script (naming one lazy chunk), style and lazy chunk. */
const deploy = (build: string): Record<string, string> => ({
  [ROOT]: html(build),
  [at(`assets/index-${build}.js`)]: `import(\`./country-bases-${build}.js\`)`,
  [at(`assets/index-${build}.css`)]: 'body{}',
  [at(`assets/country-bases-${build}.js`)]: 'export default {}',
})

type Key = string | { url: string }
const urlOf = (key: Key) => (typeof key === 'string' ? key : key.url)

function worker() {
  const stores = new Map<string, Map<string, Response>>()
  const state = { files: deploy('aaaaaaaa'), full: false }

  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>()
    stores.set(name, store)
    return {
      match: async (key: Key) => store.get(urlOf(key))?.clone(),
      put: async (key: Key, response: Response) => {
        if (state.full) throw new Error('QuotaExceededError')
        store.set(urlOf(key), response)
      },
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (key: Key) => store.delete(urlOf(key)),
    }
  }
  const caches = {
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  }
  const fetch = vi.fn(async (key: Key) => {
    const body = state.files[urlOf(key)]
    if (body === undefined) return new Response('', { status: 404 })
    return new Response(body, { headers: { 'content-type': 'text/html' } })
  })

  const listeners: Record<string, (event: unknown) => void> = {}
  const self = {
    location: new URL('sw.js', ROOT),
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners[type] = listener
    },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  }
  new Function('self', 'caches', 'fetch', 'console', source)(self, caches, fetch, {
    warn: () => {},
  })

  /** Fires an event and waits for everything it handed to respondWith and waitUntil. */
  async function dispatch(type: string, request?: { url: string; mode?: string }) {
    const pending: Promise<unknown>[] = []
    let response: Promise<Response> | undefined
    listeners[type]({
      request: request && { method: 'GET', ...request },
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
      respondWith: (promise: Promise<Response>) => {
        response = promise
      },
    })
    const result = await response
    await Promise.all(pending)
    return result
  }

  const cached = () =>
    [...stores].filter(([name]) => name.endsWith('-shell')).flatMap(([, s]) => [...s.keys()])
  const shell = async () => (await (await open('night-owl-v2-shell')).match(ROOT))?.text()
  const navigate = () => dispatch('fetch', { url: ROOT, mode: 'navigate' })

  return { stores, state, fetch, dispatch, navigate, cached, shell, open }
}

describe('service worker', () => {
  it('never intercepts cross-origin requests', async () => {
    const sw = worker()
    expect(await sw.dispatch('fetch', { url: 'https://stream.example.org/live' })).toBeUndefined()
    expect(sw.fetch).not.toHaveBeenCalled()
  })

  it('deletes only its own old caches on activate', async () => {
    const sw = worker()
    for (const name of ['night-owl-v1-shell', 'night-owl-v2-shell', 'other-app']) await sw.open(name)
    await sw.dispatch('activate')
    expect([...sw.stores.keys()]).toEqual(['night-owl-v2-shell', 'other-app'])
  })

  it('caches the lazy chunk named in the entry script at install', async () => {
    const sw = worker()
    await sw.dispatch('install')
    expect(sw.cached()).toContain(at('assets/country-bases-aaaaaaaa.js'))
    expect(await sw.shell()).toBe(html('aaaaaaaa'))
  })

  it('fails the install, storing no shell, when a script is missing', async () => {
    const sw = worker()
    delete sw.state.files[at('assets/index-aaaaaaaa.js')]
    await expect(sw.dispatch('install')).rejects.toThrow()
    expect(await sw.shell()).toBeUndefined()
  })

  it('keeps the old shell and assets when an update is interrupted', async () => {
    const sw = worker()
    await sw.dispatch('install')
    const before = sw.cached()
    sw.state.files = deploy('bbbbbbbb')
    delete sw.state.files[at('assets/index-bbbbbbbb.css')]

    const response = await sw.navigate()

    expect(await response?.text()).toBe(html('bbbbbbbb'))
    expect(await sw.shell()).toBe(html('aaaaaaaa'))
    expect(sw.cached()).toEqual(expect.arrayContaining(before))
  })

  it('swaps the shell and prunes old bundles after a complete update', async () => {
    const sw = worker()
    await sw.dispatch('install')
    sw.state.files = deploy('bbbbbbbb')

    await sw.navigate()

    expect(await sw.shell()).toBe(html('bbbbbbbb'))
    expect(sw.cached().sort()).toEqual(Object.keys(deploy('bbbbbbbb')).sort())
  })

  it('returns the network response when the cache is full', async () => {
    const sw = worker()
    sw.state.full = true
    const asset = await sw.dispatch('fetch', { url: at('assets/index-aaaaaaaa.css') })
    expect(await asset?.text()).toBe('body{}')
    expect((await sw.navigate())?.status).toBe(200)
  })
})
