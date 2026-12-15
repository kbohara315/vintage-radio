import * as T from 'three'
import type { Radio } from '../../hooks/useRadio'
import { BAND_RANGE } from '../../types'
import type { buildSony } from './cabinet'

type Parts = ReturnType<typeof buildSony>['panelControls']
export type Control = 'tuning' | 'volume' | 'tone' | 'loudness' | 'band' | 'dial'
const dialRatio = (r: Radio) => {
  const range = BAND_RANGE[r.band]
  return (r.freq[r.band] - range.min) / (range.max - range.min)
}

// Use the same coordinates as the printed scales in finishes.ts.
const travel = 103
const bottom = -42
export function updatePanel(parts: Parts, radio: Radio) {
  parts.needle.position.y = bottom + travel * dialRatio(radio)
  parts.tuning.rotation.z = -dialRatio(radio) * Math.PI * 6
  parts.volume.rotation.z = (0.5 - radio.volume) * 1.45 * Math.PI
  parts.tone.rotation.z = (0.5 - radio.tone) * 1.45 * Math.PI
  parts.band.position.x = radio.band === 'FM' ? 117 : 123
  parts.loudness.position.x = radio.loudness ? 123 : 117
  parts.scale.emissiveIntensity = radio.power ? 1.7 : 0
  parts.pointer.emissiveIntensity = radio.power ? 1 : 0
}

export function bindPanel(
  canvas: HTMLCanvasElement,
  camera: T.PerspectiveCamera,
  parts: Parts,
  current: () => Radio,
  indicate: (control: Control | null) => void,
) {
  const ray = new T.Raycaster()
  const coords = new T.Vector2()
  const point = new T.Vector3()
  const dialPlane = new T.Plane(new T.Vector3(0, 0, 1), -56)
  const targets = (['tuning', 'volume', 'tone', 'band', 'loudness'] as const).map((name) => ({
    name,
    plane: new T.Plane(new T.Vector3(0, 0, 1), -parts[name].position.z),
    width: name === 'tuning' ? 24 : 21,
    height: name === 'tuning' ? 22 : name === 'band' || name === 'loudness' ? 10.25 : 17,
  }))
  function aim(e: MouseEvent) {
    const rect = canvas.getBoundingClientRect()
    coords.set(
      ((e.clientX - rect.left) * 2) / rect.width - 1,
      1 - ((e.clientY - rect.top) * 2) / rect.height,
    )
    ray.setFromCamera(coords, camera)
  }
  function pick(e: MouseEvent): Control | null {
    aim(e)
    // The back and the sides are always safe to grab, even opposite the controls.
    if (ray.ray.direction.z > -0.28) return null
    for (const t of targets) {
      if (!ray.ray.intersectPlane(t.plane, point)) continue
      if (Math.abs(point.x - 120) < t.width && Math.abs(point.y - parts[t.name].position.y) < t.height)
        return t.name
    }
    if (
      ray.ray.intersectPlane(dialPlane, point) &&
      Math.abs(point.x - 72) < 21 &&
      Math.abs(point.y - 9) < 74
    )
      return 'dial'
    return null
  }
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  let drag:
    | {
        id: number
        name: Control
        x: number
        y: number
        value: number
        moved: boolean
        axis?: 'x' | 'y' | 'circle'
        angle: number | null
        cx: number
        cy: number
      }
    | undefined
  let feedbackTimer: number | undefined
  function show(control: Control | null) {
    clearTimeout(feedbackTimer)
    indicate(control)
  }
  function fade() {
    feedbackTimer = window.setTimeout(() => indicate(null), 950)
  }
  function tune(fraction: number) {
    const r = current(),
      range = BAND_RANGE[r.band]
    r.setFreq(range.min + fraction * (range.max - range.min))
  }
  function moveNeedle(e: MouseEvent) {
    aim(e)
    if (ray.ray.intersectPlane(dialPlane, point)) tune((point.y - bottom) / travel)
  }
  // Intercept front controls in the capture phase, before OrbitControls starts a rotation.
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (drag) {
        e.stopImmediatePropagation()
        return
      }
      if (!e.isPrimary || e.button !== 0) return
      const name = pick(e)
      if (!name) return
      e.stopImmediatePropagation()
      canvas.setPointerCapture(e.pointerId)
      const r = current()
      const value = name === 'tone' || name === 'volume' ? r[name] : dialRatio(r)
      const rect = canvas.getBoundingClientRect()
      const center = name === 'dial' ? parts.needle : parts[name]
      point.copy(center.position).project(camera)
      const cx = rect.left + ((point.x + 1) * rect.width) / 2
      const cy = rect.top + ((1 - point.y) * rect.height) / 2
      // A tangential drag at the rim can turn the knob through multiple revolutions.
      const dx = e.clientX - cx,
        dy = e.clientY - cy
      const angle = Math.hypot(dx, dy) >= 12 ? Math.atan2(dy, dx) : null
      drag = { id: e.pointerId, name, x: e.clientX, y: e.clientY, value, moved: false, cx, cy, angle }
      if (name === 'dial') moveNeedle(e)
      show(name)
    },
    options,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!drag) {
        if (e.pointerType === 'mouse' && !e.buttons) {
          const name = pick(e)
          canvas.style.cursor = !name
            ? 'grab'
            : name === 'band' || name === 'loudness'
              ? 'pointer'
              : 'ns-resize'
        }
        return
      }
      e.stopImmediatePropagation()
      if (e.pointerId !== drag.id) return
      const dx = e.clientX - drag.x,
        dy = drag.y - e.clientY
      if (!drag.moved && Math.hypot(dx, dy) < 4) return
      drag.moved = true
      const r = current()
      switch (drag.name) {
        case 'dial':
          moveNeedle(e)
          break
        case 'band':
          if (Math.abs(dx) > 4) r.setBand(dx > 0 ? 'AM' : 'FM')
          return
        case 'loudness':
          if (Math.abs(dx) > 4) r.setLoudness(dx > 0)
          return
        default: {
          const tuning = drag.name === 'tuning'
          if (!drag.axis) {
            const radial =
              drag.angle === null
                ? 1
                : Math.abs(dx * Math.cos(drag.angle) - dy * Math.sin(drag.angle)) / Math.hypot(dx, dy)
            drag.axis = radial < 0.36 ? 'circle' : Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
          }
          let value = drag.value
          if (drag.axis === 'circle' && drag.angle !== null) {
            const angle = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx)
            const step = angle - drag.angle
            drag.angle = angle
            value = drag.value = T.MathUtils.clamp(
              value + Math.atan2(Math.sin(step), Math.cos(step)) / ((tuning ? 6 : 1.45) * Math.PI),
              0,
              1,
            )
          } else {
            value += (drag.axis === 'x' ? dx : dy) / (tuning ? 480 : 155)
          }
          if (drag.name === 'volume') r.setVolume(value)
          else if (drag.name === 'tone') r.setTone(value)
          else tune(value)
        }
      }
      r.tick()
    },
    options,
  )
  function end(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    e.stopImmediatePropagation()
    const r = current()
    if (!drag.moved && e.type === 'pointerup') {
      if (drag.name === 'volume') r.togglePower()
      if (drag.name === 'band') r.toggleBand()
      if (drag.name === 'loudness') r.setLoudness(!r.loudness)
      if (drag.name === 'tuning') {
        r.nextStation()
        if (!r.power) r.togglePower()
      }
      if (drag.name === 'tone') r.setTone(0.5)
    }
    drag = undefined
    fade()
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(name, end, options)
  canvas.addEventListener(
    'wheel',
    (e) => {
      const name = pick(e)
      if (!name || e.ctrlKey || !e.deltaY) return
      e.stopImmediatePropagation()
      e.preventDefault()
      const step = -Math.sign(e.deltaY),
        r = current()
      if (name === 'volume') r.nudgeVolume(step * 0.04)
      else if (name === 'tone') r.setTone(r.tone + step * 0.05)
      else if (name === 'band') r.setBand(step > 0 ? 'FM' : 'AM')
      else if (name === 'loudness') r.setLoudness(step > 0)
      else r.nudgeFreq(step * (e.shiftKey ? 10 : 1))
      r.tick()
      show(name)
      fade()
    },
    { ...options, passive: false },
  )
  return {
    pick,
    dispose() {
      listeners.abort()
      clearTimeout(feedbackTimer)
    },
  }
}
