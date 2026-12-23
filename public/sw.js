/*
 * Service worker for the Vintage Radio PWA.
 *
 * Its two jobs: make the app installable, and keep the radio's shell on screen when the phone is
 * offline. The live streams are cross-origin and never cached or touched — they need a network
 * connection, and a stale stream is worse than a dead one.
 *
 * Everything is same-origin and relative, so it works from a GitHub Pages sub-path as well as from
 * a domain root.
 */

const VERSION = 'night-owl-v2'
const CACHE = `${VERSION}-shell`

/** The app's own directory (…/vintage-radio/), resolved from this script's URL. */
const ROOT = new URL('./', self.location).href

/** How Vite writes a hashed file inside a bundle: `./name-hash.js`, or `assets/name-hash.css`. */
const HASHED = /(?:\.\/|assets\/)([\w.-]+-[\w-]{8}\.\w+)/g

/**
 * Stores a new shell, for install and for later deploys. The HTML goes in only after every script
 * and style it names is cached, and old bundles go only after that, so a failure or an interrupted
 * download leaves the previous shell complete.
 */
async function update(response) {
  const html = await response.clone().text()
  const cache = await caches.open(CACHE)
  const current = await cache.match(ROOT)
  if (current && (await current.text()) === html) return

  const assetsRoot = new URL('assets/', ROOT).href
  const assets = new Set()
  for (const match of html.matchAll(/(?:src|href)\s*=\s*"([^"]+)"/g)) {
    const url = new URL(match[1], ROOT)
    if (url.origin === self.location.origin) assets.add(url.href)
  }
  const required = new Set([...assets].filter((url) => url.startsWith(assetsRoot)))

  // A Set also visits what is added during the loop, so lazy chunks of lazy chunks are found too.
  for (const url of assets) {
    try {
      const hashed = url.startsWith(assetsRoot)
      let asset = hashed ? await cache.match(url) : undefined
      if (!asset) {
        // A hashed file never changes, so the HTTP cache's copy is good.
        asset = await fetch(url, hashed ? {} : { cache: 'reload' })
        if (!asset.ok) throw new Error(`${url} responded ${asset.status}`)
        await cache.put(url, asset.clone())
      }
      if (url.endsWith('.js')) {
        for (const match of (await asset.text()).matchAll(HASHED)) {
          assets.add(assetsRoot + match[1])
        }
      }
    } catch (error) {
      // Lazy chunks and unhashed files are retried on first use; scripts and styles are not optional.
      if (required.has(url)) throw error
    }
  }

  await cache.put(ROOT, response)

  const stale = (await cache.keys()).filter(
    (request) => request.url.startsWith(assetsRoot) && !assets.has(request.url),
  )
  await Promise.all(stale.map((request) => cache.delete(request)))
}

async function precache() {
  const response = await fetch(ROOT, { cache: 'reload' })
  if (!response.ok) throw new Error(`shell responded ${response.status}`)
  await update(response)
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key.startsWith('night-owl-') && key !== CACHE).map((key) => caches.delete(key)))
      await self.clients.claim()
    })(),
  )
})

/** Only the app's own page may become the offline shell. */
function isShell(response, url) {
  const { pathname } = new URL(url)
  const root = new URL(ROOT).pathname
  return (
    response.ok &&
    (pathname === root || pathname === `${root}index.html`) &&
    Boolean(response.headers.get('content-type')?.includes('text/html'))
  )
}

/** Fresh page when online, the cached shell when not. */
async function navigation(event) {
  const { request } = event
  try {
    const response = await fetch(request)
    if (isShell(response, request.url)) {
      event.waitUntil(
        update(response.clone()).catch((error) => console.warn('Shell update failed:', error)),
      )
    }
    return response
  } catch {
    const cache = await caches.open(CACHE)
    const cached = (await cache.match(request)) || (await cache.match(ROOT))
    if (cached) return cached
    return new Response('Offline and nothing cached yet.', {
      status: 503,
      headers: { 'content-type': 'text/plain' },
    })
  }
}

/** Cached copy immediately, a fresh one next time the network answers. */
async function asset(request) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request)

  const network = fetch(request)
    .then(async (response) => {
      // A full quota must not turn a good response into an error.
      if (response.ok) await cache.put(request, response.clone()).catch(() => {})
      return response
    })
    .catch(() => new Response('', { status: 504, statusText: 'Offline' }))

  return cached || network
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  // Cross-origin: streams, fonts, anything else. Let the browser handle it.
  if (url.origin !== self.location.origin) return

  event.respondWith(request.mode === 'navigate' ? navigation(event) : asset(request))
})
