import { describe, expect, it } from 'vitest'
import type { Station } from '../types'
import {
  DIAL,
  freqAt,
  posOf,
  project,
  rubber,
  scaleLength,
  snap,
  springOmega,
  springStep,
  unrubber,
} from './tuningStrip'

const fm = (freq: number): Station => ({ id: `${freq}`, name: `${freq}`, band: 'FM', freq, streamUrl: `https://x/${freq}` })
const stations = [fm(91.2), fm(92), fm(107.8)]
const land = (freq: number, velocity = 0) =>
  snap('FM', stations, posOf('FM', freq) + project(velocity), DIAL.FM.reach)

/** Runs the spring from rest at 0 px; returns the peak speed, overshoot and end position. */
function run(target: number, velocity: number) {
  const omega = springOmega(target, velocity)
  let pos = 0
  let v = velocity
  let peak = 0
  let furthest = 0
  for (let i = 0; i < 300; i++) {
    ;[pos, v] = springStep(pos, v, target, omega, 1 / 60)
    peak = Math.max(peak, Math.abs(v))
    furthest = Math.max(furthest, pos)
  }
  return { pos, peak, over: furthest - target }
}

describe('dial mapping', () => {
  it('round-trips and quantises to the dial step', () => {
    expect(freqAt('FM', posOf('FM', 91.2))).toBe(91.2)
    expect(freqAt('AM', posOf('AM', 760) + 3)).toBe(760)
    expect(freqAt('FM', -500)).toBe(88)
    expect(freqAt('AM', 99999)).toBe(1600)
  })
})

describe('rubber band', () => {
  it('resists past the ends and can be undone', () => {
    const end = scaleLength('FM')
    expect(rubber(500, end, 300)).toBe(500)
    expect(rubber(-100, end, 300)).toBeGreaterThan(-100)
    expect(rubber(-100, end, 300)).toBeLessThan(0)
    expect(unrubber(rubber(-100, end, 300), end, 300)).toBeCloseTo(-100)
    expect(unrubber(rubber(end + 250, end, 300), end, 300)).toBeCloseTo(end + 250)
  })
})

describe('landing', () => {
  it('projects momentum, capped', () => {
    expect(project(400)).toBeCloseTo(199.6)
    expect(project(-9000)).toBe(-720)
  })
  it('takes the nearest station within reach', () => {
    expect(land(91.5).station?.freq).toBe(91.2)
    expect(land(90.7).freq).toBe(91.2)
    expect(land(91.8).freq).toBe(92)
  })
  it('stays between stations otherwise', () => {
    expect(land(95.04)).toEqual({ freq: 95, station: null })
  })
  it('lands where a flick is heading, not where it was let go', () => {
    expect(land(90, 140).freq).toBe(91.2)
  })
  it('a throw past the end still finds the last station', () => {
    expect(snap('FM', [fm(107.8)], 99999, DIAL.FM.reach).freq).toBe(107.8)
  })
})

describe('spring', () => {
  it('settles from rest without overshoot', () => {
    const r = run(200, 0)
    expect(r.pos).toBeCloseTo(200)
    expect(r.over).toBeLessThanOrEqual(0)
  })
  it('coasts down from a flick without speeding up', () => {
    const r = run(project(1000), 1000)
    expect(r.pos).toBeCloseTo(499, 0)
    expect(r.peak).toBeLessThan(1100)
    expect(r.over).toBeLessThanOrEqual(0)
  })
  it('stays stable over a very long frame', () => {
    expect(springStep(0, 4000, 100, 16, 10)[0]).toBeCloseTo(100)
  })
})
