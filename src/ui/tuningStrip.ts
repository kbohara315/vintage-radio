// The tuning dial's maths. A "position" is pixels along the printed scale from the low end.
import { clampFreq } from '../hooks/useRadio'
import { BAND_RANGE, type Band, type Station } from '../types'

/** px per MHz / kHz; tick, half and numbered mark spacing; how far a release is pulled to a station. */
export const DIAL = {
  FM: { px: 60, tick: 0.1, half: 0.5, major: 1, reach: 0.5 },
  AM: { px: 1.2, tick: 10, half: 50, major: 100, reach: 30 },
}
export const TAP_REACH_PX = 22
const MAX_THROW_PX = 720

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const posOf = (band: Band, freq: number) => (freq - BAND_RANGE[band].min) * DIAL[band].px
export const exactFreq = (band: Band, pos: number) => BAND_RANGE[band].min + pos / DIAL[band].px
export const freqAt = (band: Band, pos: number) => clampFreq(band, exactFreq(band, pos))
export const scaleLength = (band: Band) => posOf(band, BAND_RANGE[band].max)

const give = (over: number, width: number) => (over * width * 0.55) / (width + 0.55 * over)
const ungive = (shown: number, width: number) =>
  (shown * width) / (0.55 * (width - Math.min(shown, width - 1)))

/** Past either end the scale follows the finger less and less. */
export function rubber(pos: number, end: number, width: number) {
  if (pos < 0) return -give(-pos, width)
  return pos > end ? end + give(pos - end, width) : pos
}

/** Inverse of rubber, so a dial grabbed while past an end does not jump. */
export function unrubber(pos: number, end: number, width: number) {
  if (pos < 0) return -ungive(-pos, width)
  return pos > end ? end + ungive(pos - end, width) : pos
}

/** Distance (px) a release at `velocity` (px/s) coasts: exponential decay, rate 0.998 per ms. */
export const project = (velocity: number) =>
  clamp((velocity / 1000) * (0.998 / 0.002), -MAX_THROW_PX, MAX_THROW_PX)

/** Where to rest for a position: exactly on a station within `reach` (MHz / kHz), else on the dial step. */
export function snap(band: Band, stations: readonly Station[], pos: number, reach: number) {
  const at = clamp(exactFreq(band, pos), BAND_RANGE[band].min, BAND_RANGE[band].max)
  let station: Station | null = null
  for (const s of stations) {
    const d = Math.abs(s.freq - at)
    if (s.band === band && d <= reach + 1e-6 && (!station || d < Math.abs(station.freq - at))) station = s
  }
  return { freq: clampFreq(band, station ? station.freq : at), station }
}

/**
 * Spring stiffness (rad/s). A throw gets a slower spring, so the dial coasts down from the
 * finger's speed instead of speeding up after release.
 */
export function springOmega(distance: number, velocity: number) {
  const coast = (2 * velocity) / distance
  return Math.abs(velocity) > 300 && coast > 0 ? clamp(coast, 4.5, 16) : 16
}

/** Exact critically damped step, stable at any frame length. */
export function springStep(pos: number, velocity: number, target: number, omega: number, dt: number) {
  const d = pos - target
  const j = (velocity + omega * d) * dt
  const e = Math.exp(-omega * dt)
  return [target + (d + j) * e, (velocity - omega * j) * e] as const
}
