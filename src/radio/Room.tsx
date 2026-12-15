import { useLayoutEffect, useRef } from 'react'
import * as T from 'three'
import { toStagePoint } from '../hooks/useOrientation'
import type { useRadio } from '../hooks/useRadio'
import { BAND_RANGE, N_BARS } from '../types'
import { buildRoom } from './model'

type Radio = ReturnType<typeof useRadio>
const fraction = (r: Radio) => {
  const { min, max } = BAND_RANGE[r.band]
  return (r.freq[r.band] - min) / (max - min)
}

export function Room({ radio, onUnavailable }: { radio: Radio; onUnavailable: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useRef(radio)
  const refresh = useRef(() => {})
  useLayoutEffect(() => {
    live.current = radio
    refresh.current()
  }, [radio])
  useLayoutEffect(() => {
    const el = canvas.current!
    const context = el.getContext('webgl2', { antialias: true })
    if (!context) {
      onUnavailable()
      return
    }
    const renderer = new T.WebGLRenderer({ canvas: el, context })
    const { bars, scene, hits, volume, tuning, slider, led, needle, dial, scales, grille } = buildRoom()
    const camera = new T.PerspectiveCamera(32, 1, 0.1, 100)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const levels = { level: 0, bass: 0, mid: 0, treble: 0, spectrum: new Float32Array(N_BARS) }
    const matrix = new T.Matrix4()
    let velocity = 0
    let coastingAt = 0
    let yaw = -0.105,
      pitch = 0.135,
      frame = 0,
      last = 0
    function draw(now: number) {
      frame = 0
      const r = live.current
      const delta = Math.min(0.05, (now - last) / 1000)
      last = now
      if (reduced.matches) velocity = 0
      if (velocity) {
        const { min, max } = BAND_RANGE[r.band]
        coastingAt = T.MathUtils.clamp(coastingAt + velocity * delta, 0, 1)
        r.setFreq(min + coastingAt * (max - min))
        velocity *= Math.exp(-delta * 15)
        if (Math.abs(velocity) < 0.02 || coastingAt === 0 || coastingAt === 1) velocity = 0
      }
      const n = fraction(r)
      volume.rotation.z = (0.5 - r.volume) * 1.5 * Math.PI
      tuning.rotation.z = -n * 6 * Math.PI
      needle.position.x = 1.38 + 2.4 * ((150 + 950 * n) / 1200 - 0.5)
      dial.material.map = dial.material.emissiveMap = scales[r.band]
      const moving = r.power && !reduced.matches
      bars.visible = moving
      if (moving) {
        r.readVisual(levels)
        for (let i = 0; i < N_BARS; i++) {
          const height = 0.015 + 0.45 * levels.spectrum[i]
          matrix.makeScale(1, height, 1).setPosition(-2.54 + i * 0.1, 0.61 + height / 2, 0.87)
          bars.setMatrixAt(i, matrix)
        }
        bars.instanceMatrix.needsUpdate = true
      }
      const light = r.power ? 1.15 + (moving ? levels.level * 0.6 : 0) : 0
      const slide = r.band === 'FM' ? 1.53 : 1.23
      const ease = reduced.matches ? 1 : 1 - Math.exp(-delta * 22)
      slider.position.x += (slide - slider.position.x) * ease
      dial.material.emissiveIntensity +=
        (light - dial.material.emissiveIntensity) * (reduced.matches ? 1 : 1 - Math.exp(-delta * 7))
      grille.material.color.setScalar(moving ? 1 + levels.mid * 0.28 : 1)
      led.material.color.set(r.power ? 0xff4816 : 0x541b11).multiplyScalar(1 + r.tuning.signal)
      renderer.render(scene, camera)
      if (
        velocity ||
        moving ||
        Math.abs(slider.position.x - slide) > 0.001 ||
        Math.abs(light - dial.material.emissiveIntensity) > 0.005
      )
        requestDraw()
    }
    function requestDraw() {
      if (!frame) frame = requestAnimationFrame(draw)
    }
    refresh.current = requestDraw
    dial.material.emissiveIntensity = 0
    function position() {
      const w = el.clientWidth,
        h = el.clientHeight
      if (!w || !h) return
      camera.aspect = w / h
      const span = Math.max(
        6.1,
        Math.min(9.9, 6.95 + Math.max(0, camera.aspect - 1) * 3) / camera.aspect,
      )
      const distance = Math.max(10, span * 0.87)
      camera.fov = T.MathUtils.radToDeg(2 * Math.atan(span / (2 * distance)))
      const center = new T.Vector3(0, 1.9, 0.55)
      camera.position.setFromSphericalCoords(distance, Math.PI / 2 - pitch, yaw).add(center)
      camera.lookAt(center)
      // Reserve space for the station strip on short landscape displays.
      const shift = h < 540 && w > h ? Math.max(0, Math.min(96, 192 + h * 0.52 - w / 2)) : 0
      camera.setViewOffset(w, h, shift, w <= h ? -Math.min(65, h * 0.12) : 0, w, h)
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      requestDraw()
    }
    const observer = new ResizeObserver(() => {
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
      renderer.setSize(el.clientWidth, el.clientHeight, false)
      position()
    })
    observer.observe(el)
    const ray = new T.Raycaster()
    function pick(e: MouseEvent) {
      const { x, y } = toStagePoint(e.clientX, e.clientY)
      ray.setFromCamera(
        new T.Vector2((2 * x) / el.clientWidth - 1, 1 - (2 * y) / el.clientHeight),
        camera,
      )
      return ray.intersectObjects(hits, false)[0]?.object
    }
    type Drag = {
      id: number
      name: string
      x: number
      y: number
      start: number
      yaw: number
      pitch: number
      cx: number
      cy: number
      angle: number
      raw: number
      speed: number
      time: number
      circular: boolean
      slid: boolean
    }
    let drag: Drag | undefined
    const listeners = new AbortController()
    const opts = { signal: listeners.signal }
    el.addEventListener(
      'pointerdown',
      (e) => {
        if (drag || e.button !== 0) return
        el.setPointerCapture(e.pointerId)
        const hit = pick(e)
        const name = hit?.name ?? ''
        const { x, y } = toStagePoint(e.clientX, e.clientY)
        const p = (hit ?? volume).position.clone().project(camera)
        const cx = ((1 + p.x) * el.clientWidth) / 2,
          cy = ((1 - p.y) * el.clientHeight) / 2
        const r = live.current
        drag = {
          id: e.pointerId,
          name,
          x,
          y,
          start: name === 'volume' ? r.volume : fraction(r),
          yaw,
          pitch,
          cx,
          cy,
          angle: Math.atan2(y - cy, x - cx),
          raw: name === 'volume' ? r.volume : fraction(r),
          time: e.timeStamp,
          speed: 0,
          circular:
            Math.hypot(x - cx, y - cy) > Math.min(el.clientHeight / 6.1, el.clientWidth / 7) * 0.16,
          slid: false,
        }
        el.style.cursor = 'grabbing'
      },
      opts,
    )
    let lastTick = 0
    el.addEventListener(
      'pointermove',
      (e) => {
        if (!drag) {
          el.style.cursor = pick(e) ? 'pointer' : 'grab'
          return
        }
        const d = drag
        if (e.pointerId !== d.id) return
        const { x, y } = toStagePoint(e.clientX, e.clientY)
        const dx = x - d.x,
          dy = y - d.y
        if (!d.name) {
          yaw = T.MathUtils.clamp(d.yaw - (dx * 2) / el.clientWidth, -0.68, 0.68)
          pitch = T.MathUtils.clamp(d.pitch + (dy * 1.2) / el.clientHeight, 0.035, 0.47)
          position()
          return
        }
        if (d.name === 'band') {
          if (Math.abs(dx) > 6) {
            d.slid = true
            live.current.setBand(dx > 0 ? 'FM' : 'AM')
          }
          return
        }
        const r = live.current
        const angle = Math.atan2(y - d.cy, x - d.cx)
        const diff = angle - d.angle
        d.angle = angle
        const vol = d.name === 'volume'
        // Start on the rim for circular motion, or near the centre for a linear drag.
        const linear = (Math.abs(dx) > Math.abs(dy) ? dx : -dy) / (vol ? 160 : 420)
        const turn = Math.atan2(Math.sin(diff), Math.cos(diff)) / ((vol ? 1.5 : 6) * Math.PI)
        const value = T.MathUtils.clamp(d.circular ? d.raw + turn : d.start + linear, 0, 1)
        const elapsed = Math.max(8, e.timeStamp - d.time)
        d.speed = 0.35 * d.speed + (0.65 * (value - d.raw) * 1000) / elapsed
        d.time = e.timeStamp
        d.raw = value
        if (vol) r.setVolume(value)
        else {
          const { min, max } = BAND_RANGE[r.band]
          r.setFreq(min + value * (max - min))
        }
        if (e.timeStamp - lastTick > 65) {
          r.tick()
          lastTick = e.timeStamp
        }
      },
      opts,
    )
    el.addEventListener(
      'pointerup',
      (e) => {
        if (drag?.id !== e.pointerId) return
        if (
          drag.name === 'tuning' &&
          !reduced.matches &&
          e.timeStamp - drag.time < 65 &&
          Math.abs(drag.speed) > 0.35
        ) {
          velocity = T.MathUtils.clamp(drag.speed, -2, 2)
          coastingAt = drag.raw
          last = performance.now()
          requestDraw()
        }
        if (drag.name === 'band') {
          const dx = toStagePoint(e.clientX, e.clientY).x - drag.x
          if (Math.abs(dx) < 6) {
            if (!drag.slid) live.current.toggleBand()
          } else live.current.setBand(dx > 0 ? 'FM' : 'AM')
        }
      },
      opts,
    )
    el.addEventListener(
      'lostpointercapture',
      (e) => {
        if (drag?.id === e.pointerId) {
          drag = undefined
          el.style.cursor = 'grab'
        }
      },
      opts,
    )
    el.addEventListener(
      'wheel',
      (e) => {
        const hit = pick(e)
        if (!hit || hit.name === 'band') return
        e.preventDefault()
        const step = -Math.sign(e.deltaY)
        const r = live.current
        if (hit.name === 'volume') r.nudgeVolume(step * 0.03)
        else r.nudgeFreq(step * (e.shiftKey ? 10 : 1))
        r.tick()
      },
      { ...opts, passive: false },
    )
    const stopCoasting = () => {
      velocity = 0
    }
    window.addEventListener('keydown', stopCoasting, opts)
    window.addEventListener('pointerdown', stopCoasting, opts)
    window.addEventListener('wheel', stopCoasting, opts)
    reduced.addEventListener('change', requestDraw, opts)
    el.addEventListener('webglcontextrestored', requestDraw, opts)
    return () => {
      listeners.abort()
      observer.disconnect()
      cancelAnimationFrame(frame)
      refresh.current = () => {}
      const maps = new Set<T.Texture>(Object.values(scales))
      const materials = new Set<T.Material>()
      scene.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.geometry.dispose()
          materials.add(o.material)
          if (o.material.map) maps.add(o.material.map)
        }
      })
      maps.forEach((m) => m.dispose())
      materials.forEach((m) => m.dispose())
      bars.dispose()
      renderer.dispose()
    }
  }, [onUnavailable])
  return (
    <canvas
      className="room"
      ref={canvas}
      aria-label="Vintage radio. Drag the room to look around. Drag knobs up or down, tap the switch to change band."
    />
  )
}
