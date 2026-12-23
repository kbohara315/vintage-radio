import { useLayoutEffect, useMemo, useRef } from 'react'
import { stationAtDial } from '../hooks/useRadio'
import { BAND_RANGE, type Band, type Station } from '../types'
import { formatFreq } from './OnAirCard'
import {
  DIAL,
  TAP_REACH_PX,
  clamp,
  exactFreq,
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
import './tuning-strip.css'

interface Props {
  band: Band
  freq: number
  stations: readonly Station[]
  lit: boolean
  onTune(freq: number): void
  onTick(): void
  onSettle?(station: Station | null): void
}

interface Grab {
  id: number
  x: number
  /** On-screen position when touched, and the same with the rubber band taken out. */
  start: number
  raw: number
  moved: boolean
  /** The touch stopped a moving dial, so a tap only stops it. */
  caught: boolean
  /** [time, position] over the last 100 ms, for the release velocity. */
  samples: [number, number][]
}

const multiple = (value: number, of: number) => Math.abs(value / of - Math.round(value / of)) < 1e-6

function drawScale(band: Band) {
  const { min, max } = BAND_RANGE[band]
  const { tick, half, major } = DIAL[band]
  const paths = { minor: '', half: '', major: '' }
  const labels: { x: number; text: number }[] = []
  for (let i = 0; i <= Math.round((max - min) / tick); i++) {
    const f = min + i * tick
    const x = +posOf(band, f).toFixed(2)
    if (multiple(f, major)) {
      paths.major += `M${x} 21v12`
      labels.push({ x, text: Math.round(f) })
    } else if (multiple(f, half)) paths.half += `M${x} 21v9`
    else paths.minor += `M${x} 21v5`
  }
  return { paths, labels }
}

export function TuningStrip(props: Props) {
  const { band, freq, stations, lit, onTune } = props
  const root = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  const follow = useRef(() => {})
  const { paths, labels } = useMemo(() => drawScale(band), [band])
  const station = stationAtDial(stations, band, freq)

  useLayoutEffect(() => {
    latest.current = props
  })

  // All motion lives in this closure: nothing here goes through React state.
  useLayoutEffect(() => {
    const el = root.current!
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let band = latest.current.band
    let sent = latest.current.freq
    let pos = posOf(band, sent)
    let shown = pos
    let target = pos
    let velocity = 0
    let omega = 16
    let mode: 'idle' | 'drag' | 'spring' = 'idle'
    let grab: Grab | null = null
    let wheel: number | null = null
    let user = false
    let touch = false
    let dirty = false
    let raf = 0
    let last = 0
    let ticked = 0

    function send(f: number) {
      if (f === sent) return
      sent = f
      latest.current.onTune(f)
    }
    function paint(now: number) {
      if (user && now - ticked > 50) {
        const a = exactFreq(band, shown)
        const b = exactFreq(band, pos)
        const { major } = DIAL[band]
        if (
          Math.floor(a / major) !== Math.floor(b / major) ||
          latest.current.stations.some((s) => s.band === band && a < s.freq !== b < s.freq)
        ) {
          ticked = now
          latest.current.onTick()
        }
      }
      shown = pos
      layer.current!.style.transform = `translate3d(${-pos}px,0,0)`
    }
    function rest() {
      mode = 'idle'
      velocity = 0
      if (!user) return
      user = false
      const landed = stationAtDial(latest.current.stations, band, freqAt(band, pos))
      if (landed && touch) navigator.vibrate?.(8)
      latest.current.onSettle?.(landed)
    }
    function frame(now: number) {
      raf = 0
      let arrived = false
      if (mode === 'spring') {
        const dt = last ? clamp((now - last) / 1000, 0, 0.05) : 1 / 60
        last = now
        ;[pos, velocity] = springStep(pos, velocity, target, omega, dt)
        arrived = Math.abs(pos - target) < 0.5 && Math.abs(velocity) < 15
        if (arrived) pos = target
      }
      paint(now)
      if (dirty) {
        dirty = false
        send(freqAt(band, mode === 'drag' ? pos : target))
      }
      if (arrived) rest()
      else if (mode === 'spring') wake()
    }
    function wake() {
      raf ||= requestAnimationFrame(frame)
    }
    function go(f: number, v: number) {
      if (mode !== 'spring') last = 0
      mode = 'spring'
      target = posOf(band, f)
      velocity = v
      omega = springOmega(target - pos, v)
      if (reduced.matches) {
        pos = target
        velocity = 0
      }
      wake()
    }

    function down(e: PointerEvent) {
      if (grab || e.button !== 0) return
      el.setPointerCapture(e.pointerId)
      const caught = mode === 'spring' && Math.abs(velocity) > 60
      grab = {
        id: e.pointerId,
        x: e.clientX,
        start: pos,
        raw: unrubber(pos, scaleLength(band), el.clientWidth),
        moved: false,
        caught,
        samples: [[e.timeStamp, pos]],
      }
      mode = 'drag'
      velocity = 0
      wheel = null
      user = true
      touch = e.pointerType === 'touch'
      // The radio was told the destination of the throw; bring it back to the needle.
      if (caught) {
        dirty = true
        wake()
      }
    }
    function move(e: PointerEvent) {
      if (e.pointerId !== grab?.id) return
      const dx = e.clientX - grab.x
      grab.moved ||= Math.abs(dx) > 6
      pos = rubber(grab.raw - dx, scaleLength(band), el.clientWidth)
      grab.samples.push([e.timeStamp, pos])
      while (grab.samples.length > 1 && e.timeStamp - grab.samples[0][0] > 100) grab.samples.shift()
      dirty ||= grab.moved
      wake()
    }
    function up(e: PointerEvent) {
      if (e.pointerId !== grab?.id) return
      const { start, x, moved, caught, samples } = grab
      grab = null
      dirty = false
      const cancelled = e.type !== 'pointerup'
      // A vertical page pan that began on the dial must not retune it.
      if (cancelled && !moved && !caught) {
        user = false
        return go(sent, 0)
      }
      const [t0, p0] = samples[0]
      const [t1, p1] = samples[samples.length - 1]
      const v =
        !cancelled && moved && !reduced.matches && t1 > t0 && e.timeStamp - t1 < 60
          ? clamp(((p1 - p0) / (t1 - t0)) * 1000, -4000, 4000)
          : 0
      const { stations } = latest.current
      const box = el.getBoundingClientRect()
      const to =
        moved || caught
          ? snap(band, stations, pos + project(v), DIAL[band].reach)
          : snap(band, stations, start + x - box.left - box.width / 2, TAP_REACH_PX / DIAL[band].px)
      send(to.freq)
      go(to.freq, v)
    }
    function scroll(e: WheelEvent) {
      if (e.ctrlKey) return
      e.preventDefault()
      if (grab) return
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      // Capped so one mouse notch is a small turn of the dial, not a leap.
      wheel = clamp((wheel ?? pos) + clamp(delta * (e.deltaMode ? 16 : 1), -24, 24), 0, scaleLength(band))
      user = true
      touch = false
      dirty = true
      go(freqAt(band, wheel), velocity)
      omega = 22
    }

    follow.current = () => {
      const next = latest.current
      if (next.band !== band) {
        // Start from the same spot on the glass, as the set's own band switch does.
        pos *= scaleLength(next.band) / scaleLength(band)
        shown = pos
        band = next.band
        grab = null
      } else if (grab || next.freq === sent) {
        sent = next.freq
        return
      }
      sent = next.freq
      user = false
      wheel = null
      dirty = false
      go(sent, velocity)
    }

    const listeners = new AbortController()
    const { signal } = listeners
    el.addEventListener('pointerdown', down, { signal })
    el.addEventListener('pointermove', move, { signal })
    el.addEventListener('pointerup', up, { signal })
    el.addEventListener('pointercancel', up, { signal })
    el.addEventListener('lostpointercapture', up, { signal })
    el.addEventListener('wheel', scroll, { signal, passive: false })
    paint(0)
    return () => {
      listeners.abort()
      cancelAnimationFrame(raf)
    }
  }, [])

  useLayoutEffect(() => follow.current(), [band, freq])

  return (
    <div
      ref={root}
      className="tuning-strip"
      data-lit={lit}
      role="slider"
      tabIndex={0}
      aria-label="Tuning dial"
      aria-valuemin={BAND_RANGE[band].min}
      aria-valuemax={BAND_RANGE[band].max}
      aria-valuenow={freq}
      aria-valuetext={formatFreq(band, freq) + (station ? ', ' + station.name : '')}
      onKeyDown={(e) => {
        // Left/Right and PageUp/PageDown are app-wide shortcuts. These keys mean something else there.
        const { min, max, step } = BAND_RANGE[band]
        const to = { Home: min, End: max, ArrowUp: freq + step, ArrowDown: freq - step }[e.key]
        if (to === undefined || e.shiftKey) return
        e.preventDefault()
        e.stopPropagation()
        onTune(to)
      }}
    >
      <div className="tuning-window" aria-hidden="true">
        <div ref={layer} className="tuning-scale">
          <svg width={scaleLength(band)} height="44">
            <path className="tick-minor" d={paths.minor} />
            <path className="tick-half" d={paths.half} />
            <path className="tick-major" d={paths.major} />
            {labels.map(({ x, text }) => (
              <text key={text} x={x} y="16">
                {text}
              </text>
            ))}
            {stations
              .filter((s) => s.band === band)
              .map((s) => (
                <g key={s.id} className="tuning-mark">
                  <circle cx={posOf(band, s.freq)} cy="38" r="5.5" />
                  <circle cx={posOf(band, s.freq)} cy="38" r="2.5" />
                </g>
              ))}
          </svg>
        </div>
      </div>
      <span className="tuning-needle" aria-hidden="true" />
    </div>
  )
}
