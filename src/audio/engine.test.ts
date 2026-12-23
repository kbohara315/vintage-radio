import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Station } from '../types'
import { createRadioEngine } from './engine'

const st = (id: string, freq: number): Station => ({
  id, name: id, band: 'FM', freq, streamUrl: `https://example.com/${id}`,
})
const A = st('a', 90)
const B = st('b', 100)

let elements: FakeAudio[] = []
let contexts: FakeContext[] = []
let refuse = false // make play() reject as autoplay policy would
let win: EventTarget

class FakeAudio extends EventTarget {
  src = ''
  crossOrigin = ''
  preload = ''
  volume = 1
  paused = true
  ended = false
  readyState = 0
  currentTime = 0
  plays: string[] = []
  constructor() {
    super()
    elements.push(this)
  }
  setAttribute() {}
  removeAttribute() {
    this.src = ''
  }
  load() {}
  play() {
    this.plays.push(this.src)
    if (refuse) return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    this.paused = false
    this.ended = false
    return Promise.resolve()
  }
  pause() {
    if (this.paused) return
    this.paused = true
    // queued, and deliberately not cancelled by a later load()
    queueMicrotask(() => this.emit('pause'))
  }
  emit(type: string) {
    this.dispatchEvent(new Event(type))
  }
}

const param = () => ({
  value: 0,
  setTargetAtTime() {},
  setValueAtTime() {},
  cancelScheduledValues() {},
  linearRampToValueAtTime() {},
  exponentialRampToValueAtTime() {},
})
const node = () => ({
  gain: param(),
  frequency: param(),
  Q: param(),
  frequencyBinCount: 16,
  fftSize: 32,
  connect: <T>(next: T) => next,
  start() {},
  stop() {},
})

class FakeContext {
  state = 'running'
  currentTime = 0
  sampleRate = 100
  destination = node()
  constructor() {
    contexts.push(this)
  }
  createGain = node
  createBiquadFilter = node
  createOscillator = node
  createBufferSource = node
  createWaveShaper = node
  createAnalyser = node
  createMediaElementSource = node
  createBuffer = (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) })
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  suspend = vi.fn(async () => {
    this.state = 'suspended'
  })
  close = vi.fn(async () => {
    this.state = 'closed'
  })
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** The element currently holding this station's stream. */
const on = (s: Station) => elements.find((e) => e.src === s.streamUrl)

async function tuned(onPaused = vi.fn()) {
  const engine = createRadioEngine([A, B], onPaused)
  engine.setFrequency(A.freq)
  engine.setPower(true)
  await wait(400)
  return { engine, onPaused }
}

beforeEach(() => {
  elements = []
  contexts = []
  refuse = false
  win = Object.assign(new EventTarget(), { AudioContext: FakeContext })
  vi.useFakeTimers()
  vi.stubGlobal('window', win)
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('performance', { now: () => Date.now() })
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('release', () => {
  it('drops the source and suspends the context after power off', async () => {
    const { engine } = await tuned()
    expect(on(A)).toBeDefined()
    engine.setPower(false)
    await wait(200)
    expect(elements.every((e) => e.src === '')).toBe(true)
    await wait(1500)
    expect(contexts[0].state).toBe('suspended')
    engine.sfx('switchClick')
    expect(contexts[0].state).toBe('running')
    await wait(1600)
    expect(contexts[0].state).toBe('suspended')
    engine.destroy()
  })

  it('leaves no source, context, timer or listener after destroy', async () => {
    const removed = vi.spyOn(win, 'removeEventListener')
    const { engine } = await tuned()
    on(A)!.emit('error')
    engine.destroy()
    expect(elements.every((e) => e.src === '')).toBe(true)
    expect(contexts[0].close).toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(removed.mock.calls.map((c) => c[0]).sort()).toEqual(['keydown', 'online', 'pointerup', 'touchend'])
  })
})

describe('reconnect', () => {
  it('treats `ended` as a failure and reconnects', async () => {
    const { engine } = await tuned()
    const el = on(A)!
    el.emit('playing')
    el.ended = true
    el.emit('ended')
    expect(engine.getTuning().state).toBe('failed')
    await wait(8000)
    expect(on(A)).toBeDefined()
    engine.destroy()
  })

  it('backs off 8, 16, 32, 60, 60 s and starts over only after 30 s of playing', async () => {
    const { engine } = await tuned()
    const failThenExpect = async (delay: number) => {
      on(A)!.emit('error')
      await wait(delay - 1)
      expect(on(A)).toBeUndefined()
      await wait(1)
      expect(on(A)).toBeDefined()
    }
    for (const delay of [8000, 16000, 32000, 60000, 60000]) await failThenExpect(delay)
    on(A)!.emit('playing')
    await wait(1000)
    await failThenExpect(60000)
    on(A)!.emit('playing')
    await wait(30000)
    await failThenExpect(8000)
    engine.destroy()
  })

  it('restarts at once when the browser comes back online', async () => {
    const { engine } = await tuned()
    on(A)!.emit('error')
    win.dispatchEvent(new Event('online'))
    expect(on(A)).toBeDefined()
    engine.destroy()
  })
})

describe('gestures', () => {
  it('recovers a refused play and a suspended context when the finger lifts', async () => {
    refuse = true
    const { engine } = await tuned()
    contexts[0].state = 'suspended'
    refuse = false
    win.dispatchEvent(new Event('pointerup'))
    expect(contexts[0].state).toBe('running')
    await wait(400)
    expect(on(A)?.paused).toBe(false)
    const plays = elements.flatMap((e) => e.plays).length
    win.dispatchEvent(new Event('pointerup'))
    expect(elements.flatMap((e) => e.plays).length).toBe(plays)
    engine.destroy()
  })
})

describe('station switches', () => {
  it('ignores late events and rejections from the previous station', async () => {
    let reject: (e: unknown) => void = () => {}
    const play = vi.spyOn(FakeAudio.prototype, 'play').mockImplementation(function (this: FakeAudio) {
      this.paused = false
      return this.src === A.streamUrl ? new Promise<void>((_, bad) => (reject = bad)) : Promise.resolve()
    })
    const { engine, onPaused } = await tuned()
    const el = on(A)!
    engine.setFrequency(B.freq)
    await wait(400)
    reject(Object.assign(new Error('late'), { name: 'NotAllowedError' }))
    el.emit('ended')
    el.emit('pause')
    await wait(0)
    expect(on(B)).toBeDefined()
    expect(engine.getTuning()).toMatchObject({ station: B, state: 'connecting' })
    expect(onPaused).not.toHaveBeenCalled()
    play.mockRestore()
    engine.destroy()
  })

  it('reports an outside pause once, never its own', async () => {
    const { engine, onPaused } = await tuned()
    on(A)!.emit('playing')
    engine.setFrequency(B.freq)
    await wait(2000)
    engine.setBand('AM')
    engine.setBand('FM')
    await wait(400)
    expect(onPaused).not.toHaveBeenCalled()
    on(B)!.pause()
    await wait(0)
    expect(onPaused).toHaveBeenCalledTimes(1)
    engine.destroy()
  })
})
