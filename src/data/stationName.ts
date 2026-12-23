// Plain erasable TypeScript with no imports: scripts/build-countries.mjs loads this file with Node.

/** A broadcast FM frequency written in a station name, and the exact text to cut out of the name. */
export function dialFreq(name: string): { freq: number; token: string } | null {
  for (const m of name.matchAll(/\d+(?:[.,]\d+)*/g)) {
    const before = name.slice(0, m.index)
    const after = name.slice(m.index + m[0].length)
    const unitBefore = /(?:^|[^\p{L}\p{N}])(?:fm|mhz)[\s-]*$/iu.test(before)
    const unitAfter = after.match(/^[\s-]*(?:fm|mhz)(?![\p{L}\p{N}])/iu)?.[0]
    // Part of a longer word ("90s", "Studio54.5") is not a frequency.
    if (!unitBefore && /[\p{L}\p{N}]$/u.test(before)) continue
    if (!unitAfter && /^[\p{L}\p{N}]/u.test(after)) continue
    if (!/[.,]/.test(m[0]) && !unitBefore && !unitAfter) continue
    const freq = Math.round(Number(m[0].replace(',', '.')) * 10) / 10
    if (freq >= 88 && freq <= 108) return { freq, token: m[0] + (unitAfter ?? '') }
  }
  return null
}

/** Key under which two listings count as the same station. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\d+(?:[.,]\d+)?\s*(?:mhz|fm)(?![\p{L}\p{N}])|\d+[.,]\d+/gu, ' ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
}
