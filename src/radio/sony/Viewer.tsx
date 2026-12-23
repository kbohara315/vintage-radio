import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildBase } from './base'
import { buildSony } from './cabinet'
import { contactShadow, lampPool } from './finishes'
import { getCountryMeta } from '../../data/countries'
import type { Radio } from '../../hooks/useRadio'
import { bindPanel, updatePanel, type Control } from './interaction'
import './viewer.css'

type ViewerProps = {
  receiver: Radio
  onControl: (name: Control | null) => void
  resetId: number
  table: boolean
  night: boolean
}

const radioHome = new T.Vector3(0.485, 0.285, 1).setLength(850)
const tableHome = new T.Vector3(0.24, 0.41, 1).setLength(3200)
const { lerp, smoothstep } = T.MathUtils

function disposeScene(scene: T.Scene) {
  const maps = new Set<T.Texture>()
  const materials = new Set<T.Material>()
  const geometries = new Set<T.BufferGeometry>()
  scene.traverse((node) => {
    if (!(node instanceof T.Mesh)) return
    if (node instanceof T.InstancedMesh) node.dispose()
    geometries.add(node.geometry)
    materials.add(node.material)
  })
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof T.Texture) maps.add(value)
    material.dispose()
  }
  maps.forEach((map) => map.dispose())
  geometries.forEach((geometry) => geometry.dispose())
}

function showRadio(
  canvas: HTMLCanvasElement,
  title: HTMLElement,
  current: () => Pick<ViewerProps, 'receiver' | 'table' | 'night'>,
  onControl: ViewerProps['onControl'],
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = T.NeutralToneMapping
  renderer.toneMappingExposure = 0.87
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(28, 1, 20, 10000)
  let studio: T.WebGLRenderTarget | undefined
  function bakeStudio() {
    const room = new RoomEnvironment()
    const generator = new T.PMREMGenerator(renderer)
    studio?.dispose()
    studio = generator.fromScene(room, 0.035)
    scene.environment = studio.texture
    generator.dispose()
    room.traverse((node) => {
      if (node instanceof T.InstancedMesh) node.dispose()
    })
    room.dispose()
  }
  bakeStudio()
  const { radio, panelControls, cloth, wood } = buildSony()
  const country = buildBase(wood.clone(), () => invalidate())
  // Write premultiplied alpha straight to the transparent canvas. The relief still
  // depth-tests as one solid object, so the legs never show through the surface.
  const finishes = new Set<T.Material>()
  country.base.traverse((part) => {
    if (part instanceof T.Mesh && part !== country.shadow) {
      part.material.blending = T.NoBlending
      part.material.premultipliedAlpha = true
      finishes.add(part.material)
    }
  })
  const shadow = new T.Mesh(
    new T.PlaneGeometry(458, 219),
    new T.MeshBasicMaterial({ map: contactShadow(), transparent: true, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0, -115.7, 1)
  // The dial lamp spilling onto the surface in front of the radio, seen only at night.
  const pool = new T.Mesh(
    new T.PlaneGeometry(660, 420),
    new T.MeshBasicMaterial({ map: lampPool(), transparent: true, depthWrite: false, opacity: 0 }),
  )
  pool.rotation.x = -Math.PI / 2
  pool.position.set(70, -115.5, 170)
  scene.add(radio, shadow, pool, country.base)
  // Cache shadows whenever the physical switches and table are still.
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  radio.traverse((node) => {
    if (node instanceof T.Mesh && !node.material.transparent) {
      node.castShadow = true
      node.receiveShadow = true
    }
  })
  const key = new T.DirectionalLight(0xfff2df, 1.75)
  key.position.set(-780, 1290, 1560)
  key.castShadow = true
  // Keep the shadow texture budget fixed as the table changes shape.
  key.shadow.mapSize.set(1536, 1152)
  key.shadow.camera = new T.OrthographicCamera(-1000, 1000, 680, -820, 700, 3800)
  key.shadow.normalBias = 1.15
  key.shadow.radius = 3
  key.shadow.intensity = 0.65
  const fill = new T.DirectionalLight(0xe5efff, 1.35)
  fill.position.set(4, 2, -3)
  const lamp = new T.PointLight(0xff9a3d, 0, 0, 1)
  lamp.position.set(66, 0, 190)
  scene.add(key, fill, lamp)
  const sun = new T.Color(0xfff2df)
  const moon = new T.Color(0x9db4e6)
  canvas.addEventListener('pointerdown', interrupt, true)
  canvas.addEventListener('wheel', interrupt, { capture: true, passive: true })
  const panel = bindPanel(canvas, camera, panelControls, () => current().receiver, onControl)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enableDamping = false
  orbit.maxTargetRadius = 125
  orbit.rotateSpeed = 0.65
  const fit = tableHome.length()
  let table = current().table
  const destination = new T.Spherical().setFromVector3(tableHome)
  const homeRotation = new T.Quaternion().setFromRotationMatrix(
    new T.Matrix4().lookAt(tableHome, orbit.target, camera.up),
  )
  type Intro = { start?: number; from: T.Spherical; target: T.Vector3 }
  let intro: Intro | null = null
  let holdProjection = false
  let handoff: { start: number; title: number; relief: number } | null = null
  const framing = canvas.parentElement!
  const cabinet: T.Vector3[] = []
  const bounds = new T.Box3().setFromObject(radio)
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z]) cabinet.push(new T.Vector3(x, y, z))
  const inverse = new T.Quaternion()
  const projected = new T.Box2()
  const point = new T.Vector3()
  const screen = new T.Vector2()
  function project(p: T.Vector3) {
    point.copy(p).applyQuaternion(inverse)
    projected.expandByPoint(screen.set(point.x, point.y).multiplyScalar(fit / (fit - point.z)))
  }
  // Fit the actual silhouette at the reference distance, independent of the user's
  // dolly and pan. As we move in, centre the lens on the radio instead of the table.
  let viewChanged = true
  function changeView() {
    viewChanged = true
    invalidate()
  }
  function frameView(travel = 1, headroom = 0) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      available = framing.clientHeight
    if (!w || !h || !available) return
    const aspect = w / available
    const distance = orbit.getDistance()
    const elevation = (camera.position.y - orbit.target.y) / distance
    const opacity = smoothstep(elevation, 0.005, 0.14)
    // Until the relief has loaded, the radio keeps its own shadow.
    const covered = country.ready() ? tableOpacity : 0
    country.shadow.material.opacity = opacity * tableOpacity
    shadow.material.opacity = opacity * (1 - covered)
    shadow.visible = covered < 1
    viewChanged = false
    // On interruption the lens and view offset belong to the user as well.
    if (holdProjection) return

    const startElevation = intro ? Math.cos(intro.from.phi) : elevation
    const height = 350 + 115 * smoothstep(Math.abs(startElevation), 0.02, 0.69)
    let lens = Math.max(height, 451 / aspect) / radioHome.length()
    const offset = screen.set(0, 0)
    if (table) {
      // During the reveal, fit only the destination. Re-fitting a changing
      // silhouette on every turn would cause the lens to pump mid-shot.
      inverse.copy(intro ? homeRotation : camera.quaternion).invert()
      projected.makeEmpty()
      cabinet.forEach(project)
      country.outline.forEach(project)
      const { x, y } = projected.getSize(screen)
      const full = Math.max(x / (aspect * 0.9), y / 0.83)
      const wide = intro ? 1 : smoothstep(distance, orbit.minDistance, fit)
      const close = (Math.max(220, 345 / aspect) * fit) / orbit.minDistance
      const span = lerp(Math.min(close, full), full, wide)
      // Interpolating the lens and distance in log space gives a single,
      // continuous change in apparent size, even on a narrow portrait screen.
      lens *= (span / (fit * lens)) ** travel
      const pixelsPerUnit = (available * fit) / (span * (intro ? fit : distance))
      projected.getCenter(offset).multiplyScalar(travel ** 3 * wide * pixelsPerUnit)
      offset.y += headroom * available * smoothstep(aspect, 0.52, 1.4)
    }
    camera.fov = 2 * T.MathUtils.radToDeg(Math.atan(lens / 2))
    camera.setViewOffset(w, available, offset.x, -offset.y, w, h)
  }
  let tableOpacity = 0
  function setRelief(opacity: number) {
    tableOpacity = opacity
    for (const material of finishes) material.opacity = opacity
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const levels = { level: 0, bass: 0, mid: 0, treble: 0 }
  let frame = 0
  let dirty = true
  let drawn = 0
  let disposed = false
  // 0 = day, 1 = night; and how warm the dial lamp is. Both ease towards their goal.
  let dusk = current().night ? 1 : 0
  let glow = 0
  const ease = (value: number, goal: number, step: number) =>
    reduced.matches ? goal : value + T.MathUtils.clamp(goal - value, -step, step)
  function draw(now: number) {
    // Redraws that only follow the sound are capped at about 30 fps.
    if (!dirty && !(intro && country.ready()) && !handoff && now - drawn < 30) {
      frame = requestAnimationFrame(draw)
      return
    }
    dirty = false
    const elapsed = Math.min(50, now - drawn)
    drawn = now
    frame = 0
    const { receiver: r, table: requested, night } = current()
    dusk = ease(dusk, night ? 1 : 0, elapsed / 900)
    glow = ease(glow, r.power ? 1 : 0, elapsed / 600)
    const lighting = dusk !== (night ? 1 : 0) || glow !== (r.power ? 1 : 0)
    const switching = requested !== table
    if (switching) {
      table = requested
      if (table && !reduced.matches) {
        intro = {
          from: new T.Spherical().setFromVector3(camera.position.clone().sub(orbit.target)),
          target: orbit.target.clone(),
        }
        country.base.visible = true
        renderer.shadowMap.needsUpdate = true
      } else reset()
    }
    const animate = r.power && !reduced.matches
    if (animate) r.readVisual(levels)
    cloth.color.set('#d1c4bd').multiplyScalar(animate ? 1 + levels.bass * 0.12 : 1)
    const bandX = panelControls.band.position.x
    const loudnessX = panelControls.loudness.position.x
    updatePanel(panelControls, r)
    const warmth = glow * glow
    const sound = animate ? levels.level : 0
    panelControls.scale.emissiveIntensity = warmth * (1.7 + dusk * 0.9 + sound * 0.5)
    panelControls.pointer.emissiveIntensity = warmth
    scene.environmentIntensity = lerp(0.65, 0.17, dusk)
    key.intensity = lerp(1.75, 0.5, dusk)
    key.color.lerpColors(sun, moon, dusk)
    fill.intensity = lerp(1.35, 0.9, dusk)
    lamp.intensity = dusk * warmth * (150 + sound * 90)
    pool.material.opacity = dusk * warmth * (0.5 + sound * 0.35) * (1 - tableOpacity)
    pool.visible = pool.material.opacity > 0
    if (bandX !== panelControls.band.position.x || loudnessX !== panelControls.loudness.position.x)
      renderer.shadowMap.needsUpdate = true
    const built = table && country.show(r.country)
    if (built) {
      holdProjection = false
      renderer.shadowMap.needsUpdate = true
      viewChanged = true
    }
    if (intro) {
      // Start after the first render so building the relief and compiling its
      // shaders cannot consume the opening of the shot on a slower device.
      if (!switching && !built && country.ready()) intro.start ??= now
      const t = reduced.matches ? 1 : Math.min(1, (now - (intro.start ?? now)) / 2500)
      reveal(t, intro)
    }
    if (handoff) {
      // Finish the crossfade without writing to the camera after a gesture.
      const fade = reduced.matches ? 1 : smoothstep(now - handoff.start, 0, 220)
      setRelief(lerp(handoff.relief, 1, fade))
      title.style.opacity = String(handoff.title * (1 - fade))
      viewChanged = true
      if (fade === 1) handoff = null
    }
    if (viewChanged) frameView()
    renderer.render(scene, camera)
    // An intro waiting for the relief is woken by the load, not by polling.
    if (lighting) invalidate()
    else if (animate || (intro && country.ready()) || handoff) schedule()
  }
  function invalidate() {
    dirty = true
    schedule()
  }
  function schedule() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw)
  }
  function reveal(t: number, { from, target }: Intro) {
    // Ease into the pullback, then spend the last third gently coasting home.
    const travel = 1 - (1 - t) ** 3 * (1 + 3 * t)
    const arc = Math.sin(Math.PI * travel)
    const angle = destination.theta - from.theta
    orbit.target.copy(target).multiplyScalar(1 - travel)
    camera.position
      .setFromSphericalCoords(
        from.radius * (fit / from.radius) ** travel,
        lerp(from.phi, destination.phi, travel) - 0.11 * arc,
        from.theta + Math.atan2(Math.sin(angle), Math.cos(angle)) * travel - 0.045 * arc,
      )
      .add(orbit.target)
    camera.lookAt(orbit.target)
    setRelief(smoothstep(t, 0.12, 0.62))
    const enter = smoothstep(t, 0.12, 0.38)
    title.style.opacity = String(enter * (1 - smoothstep(t, 0.46, 0.7)))
    title.style.transform = `translateY(${(1 - enter) * 9}px)`
    // Leave space for the title above even the tallest relief, without zooming.
    frameView(travel, 0.11 * Math.sin(Math.PI * t) ** 2)
    if (t === 1) {
      intro = null
      configureOrbit()
      orbit.update()
    }
  }
  function configureOrbit() {
    orbit.panSpeed = table ? 0.45 : 0.85
    orbit.zoomSpeed = table ? 1.25 : 0.9
    orbit.minDistance = table ? Math.min(1450, orbit.getDistance()) : 345
    orbit.maxDistance = table ? fit * 2 : radioHome.length() * 2.2
  }
  function reset() {
    intro = null
    handoff = null
    holdProjection = false
    title.style.opacity = '0'
    country.base.visible = table
    setRelief(table ? 1 : 0)
    renderer.shadowMap.needsUpdate = true
    orbit.target.set(0, 0, 0)
    camera.position.copy(table ? tableHome : radioHome)
    configureOrbit()
    orbit.update()
    changeView()
  }
  function interrupt() {
    if (!intro) return
    intro = null
    holdProjection = true
    handoff = { start: performance.now(), title: Number(title.style.opacity), relief: tableOpacity }
    configureOrbit()
    changeView()
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      frameHeight = framing.clientHeight
    if (!w || !h || !frameHeight) return
    holdProjection = false
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(w, h, false)
    changeView()
  }
  function keydown(event: KeyboardEvent) {
    const field =
      event.target instanceof Element ? event.target.closest('input,textarea,select') : null
    // A slider has no use for these keys, so they still move the camera.
    const passes = field?.matches('input[type="range"]') && /^[jl+=-]$/.test(event.key)
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      document.querySelector('dialog[open], [role="dialog"][data-open]') ||
      (field && !passes)
    )
      return
    if (event.key.startsWith('Arrow') && !event.shiftKey) return
    if (intro && ['j', 'l', 'ArrowUp', 'ArrowDown', '+', '=', '-'].includes(event.key))
      interrupt()
    const p = new T.Spherical().setFromVector3(camera.position.clone().sub(orbit.target))
    switch (event.key) {
      case 'j':
        p.theta -= Math.PI / 18
        break
      case 'l':
        p.theta += Math.PI / 18
        break
      case 'ArrowUp':
        p.phi -= Math.PI / 18
        break
      case 'ArrowDown':
        p.phi += Math.PI / 18
        break
      case '+':
      case '=':
        p.radius *= 0.9
        break
      case '-':
        p.radius /= 0.9
        break
      case 'Home':
      case '0':
        reset()
        return
      default:
        return
    }
    event.preventDefault()
    p.phi = T.MathUtils.clamp(p.phi, 0.001, Math.PI - 0.001)
    camera.position.setFromSpherical(p).add(orbit.target)
    orbit.update()
  }
  reset()
  orbit.addEventListener('change', changeView)
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  observer.observe(framing)
  resize()
  function doubleClick(e: MouseEvent) {
    if (!panel.pick(e)) reset()
  }
  function restore() {
    bakeStudio()
    renderer.shadowMap.needsUpdate = true
    invalidate()
  }
  reduced.addEventListener('change', invalidate)
  canvas.addEventListener('dblclick', doubleClick)
  window.addEventListener('keydown', keydown)
  canvas.addEventListener('webglcontextrestored', restore)
  return {
    invalidate,
    reset,
    dispose() {
      disposed = true
      panel.dispose()
      reduced.removeEventListener('change', invalidate)
      observer.disconnect()
      canvas.removeEventListener('dblclick', doubleClick)
      canvas.removeEventListener('webglcontextrestored', restore)
      window.removeEventListener('keydown', keydown)
      orbit.removeEventListener('change', changeView)
      canvas.removeEventListener('pointerdown', interrupt, true)
      canvas.removeEventListener('wheel', interrupt, true)
      orbit.dispose()
      cancelAnimationFrame(frame)
      disposeScene(scene)
      key.shadow.dispose()
      studio?.dispose()
      renderer.dispose()
    },
  }
}

export default function Viewer({ receiver, onControl, resetId, table, night }: ViewerProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const title = useRef<HTMLDivElement>(null)
  const name = getCountryMeta(receiver.country).name
  const [failed, setFailed] = useState(false)
  const live = useRef({ receiver, table, night })
  const viewer = useRef<ReturnType<typeof showRadio> | null>(null)
  useLayoutEffect(() => {
    live.current = { receiver, table, night }
    viewer.current?.invalidate()
  }, [receiver, table, night])
  useEffect(() => {
    viewer.current?.reset()
  }, [resetId])
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!ref.current || !title.current) return
      try {
        viewer.current = showRadio(ref.current, title.current, () => live.current, onControl)
      } catch (error) {
        console.warn(error)
        setFailed(true)
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      viewer.current?.dispose()
      viewer.current = null
    }
  }, [onControl])
  return (
    <>
      <div
        ref={title}
        className="country-title"
        aria-hidden="true"
        style={{ fontSize: `min(9dvh, ${95 / T.MathUtils.clamp(name.length, 6, 18)}vw)` }}
      >
        {name}
      </div>
      {failed ? (
        <p className="viewer-error" role="status">
          3D view is unavailable in this browser. The controls below still work.
        </p>
      ) : (
        <canvas
          ref={ref}
          className="sony-viewer"
          aria-label="Sony ICF-9740W. Tap the lower knob for power. Drag knobs up or down, or drag the glass dial to tune. Drag the cabinet to rotate. Pinch or scroll to zoom."
        />
      )}
    </>
  )
}
