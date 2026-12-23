// Shared by the data generators: cached fetch with mirrors, atomic write, shrink guard.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export async function writeAtomic(file, text) {
  await writeFile(`${file}.tmp`, text)
  await rename(`${file}.tmp`, file)
}

/** Returns the first response that passes `check`; only such a response is cached. */
export async function cached(file, urls, headers, refresh, check = () => {}) {
  if (!refresh) {
    try {
      const text = await readFile(file, 'utf8')
      check(text)
      return text
    } catch {}
  }
  let failure
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`${url} -> ${res.status}`)
      const text = await res.text()
      check(text)
      await mkdir(dirname(file), { recursive: true })
      await writeAtomic(file, text)
      return text
    } catch (e) {
      failure = e
    }
  }
  throw failure
}

export const radioBrowser = (path) => ['de1', 'fi1'].map((host) => `https://${host}.api.radio-browser.info${path}`)

export function checkStationList(text) {
  const list = JSON.parse(text)
  if (!Array.isArray(list) || list.length === 0) throw new Error('response is not a non-empty station list')
}

/** The previous output; `[]` only when there is none yet. */
export async function readList(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
}

export const tooFew = (count, previous) => count === 0 || count < previous / 2
