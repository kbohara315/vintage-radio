import { useEffect, useLayoutEffect, useRef } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildBase } from './base'
import { buildSony } from './cabinet'
import type { Radio } from '../../hooks/useRadio'
import { bindPanel, updatePanel, type Control } from './interaction'
import './viewer.css'

type ViewerProps = { receiver: Radio; onControl: (name: Control | null) => void; resetId: number }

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
  current: () => Radio,
  onControl: ViewerProps['onControl'],
) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = T.NeutralToneMapping
  renderer.toneMappingExposure = 0.87
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(28, 1, 20, 10000)
  const room = new RoomEnvironment()
  const generator = new T.PMREMGenerator(renderer)
  const studio = generator.fromScene(room, 0.035)
  scene.environment = studio.texture
  scene.environmentIntensity = 0.65
  generator.dispose()
  room.traverse((node) => {
    if (node instanceof T.InstancedMesh) node.dispose()
  })
  room.dispose()
  const { radio, panelControls, cloth, wood } = buildSony()
  const country = buildBase(wood)
  scene.add(radio, country.base)
  // Cache shadows until a physical switch moves or the country changes.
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
  scene.add(key, fill)
  const panel = bindPanel(canvas, camera, panelControls, current, onControl)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enableDamping = false
  orbit.maxTargetRadius = 125
  orbit.panSpeed = 0.45
  orbit.rotateSpeed = 0.65
  orbit.zoomSpeed = 1.25
  const initial = new T.Vector3(0.24, 0.41, 1).normalize()
  const fit = 3200
  // Keep the lens outside even the longest coast when orbiting at maximum zoom.
  orbit.minDistance = 1450
  orbit.maxDistance = fit * 2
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
  function frameView() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      available = framing.clientHeight
    if (!w || !h || !available) return
    inverse.copy(camera.quaternion).invert()
    projected.makeEmpty()
    cabinet.forEach(project)
    country.outline.forEach(project)
    const { x, y } = projected.getSize(screen)
    const aspect = w / available
    const full = Math.max(x / (aspect * 0.9), y / 0.83)
    const distance = orbit.getDistance()
    const wide = T.MathUtils.smoothstep(distance, orbit.minDistance, fit)
    const close = (Math.max(220, 345 / aspect) * fit) / orbit.minDistance
    const span = T.MathUtils.lerp(Math.min(close, full), full, wide)
    const pixelsPerUnit = (available * fit) / (span * distance)
    const offset = projected
      .getCenter(screen)
      .multiplyScalar(wide * pixelsPerUnit)
    camera.fov = 2 * T.MathUtils.radToDeg(Math.atan(span / (2 * fit)))
    camera.setViewOffset(w, available, offset.x, -offset.y, w, h)
    const elevation = (camera.position.y - orbit.target.y) / distance
    country.shadow.material.opacity = T.MathUtils.smoothstep(elevation, 0.005, 0.14)
    viewChanged = false
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const levels = { level: 0, bass: 0, mid: 0, treble: 0 }
  let frame = 0
  function draw() {
    frame = 0
    const r = current()
    const animate = r.power && !reduced.matches
    if (animate) r.readVisual(levels)
    cloth.color.set('#d1c4bd').multiplyScalar(animate ? 1 + levels.bass * 0.12 : 1)
    const bandX = panelControls.band.position.x
    const loudnessX = panelControls.loudness.position.x
    updatePanel(panelControls, r)
    if (animate) panelControls.scale.emissiveIntensity += levels.level * 0.5
    if (bandX !== panelControls.band.position.x || loudnessX !== panelControls.loudness.position.x)
      renderer.shadowMap.needsUpdate = true
    if (country.show(r.country)) {
      renderer.shadowMap.needsUpdate = true
      viewChanged = true
    }
    if (viewChanged) frameView()
    renderer.render(scene, camera)
    if (animate) invalidate()
  }
  function invalidate() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function reset() {
    orbit.target.set(0, 0, 0)
    camera.position.copy(initial).multiplyScalar(fit)
    orbit.update()
    invalidate()
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      frameHeight = framing.clientHeight
    if (!w || !h || !frameHeight) return
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(w, h, false)
    changeView()
  }
  function keydown(event: KeyboardEvent) {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      document.querySelector('dialog[open], [role="dialog"][data-open]') ||
      (event.target instanceof Element && event.target.closest('input,textarea,select'))
    )
      return
    if (event.key.startsWith('Arrow') && !event.shiftKey) return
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
  reduced.addEventListener('change', invalidate)
  canvas.addEventListener('dblclick', doubleClick)
  window.addEventListener('keydown', keydown)
  canvas.addEventListener('webglcontextrestored', invalidate)
  return {
    invalidate,
    reset,
    dispose() {
      panel.dispose()
      reduced.removeEventListener('change', invalidate)
      observer.disconnect()
      canvas.removeEventListener('dblclick', doubleClick)
      canvas.removeEventListener('webglcontextrestored', invalidate)
      window.removeEventListener('keydown', keydown)
      orbit.removeEventListener('change', changeView)
      orbit.dispose()
      cancelAnimationFrame(frame)
      disposeScene(scene)
      key.shadow.dispose()
      studio.dispose()
      renderer.dispose()
    },
  }
}

export default function Viewer({ receiver, onControl, resetId }: ViewerProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const live = useRef(receiver)
  const viewer = useRef<ReturnType<typeof showRadio> | null>(null)
  useLayoutEffect(() => {
    live.current = receiver
    viewer.current?.invalidate()
  }, [receiver])
  useEffect(() => {
    viewer.current?.reset()
  }, [resetId])
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (ref.current) viewer.current = showRadio(ref.current, () => live.current, onControl)
    })
    return () => {
      cancelAnimationFrame(frame)
      viewer.current?.dispose()
      viewer.current = null
    }
  }, [onControl])
  return (
    <canvas
      ref={ref}
      className="sony-viewer"
      aria-label="Sony ICF-9740W. Tap the lower knob for power. Drag knobs up or down, or drag the glass dial to tune. Drag the cabinet to rotate. Pinch or scroll to zoom."
    />
  )
}
