import { useEffect, useLayoutEffect, useRef } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildBase } from './base'
import { buildSony } from './cabinet'
import { contactShadow } from './finishes'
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
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = T.NeutralToneMapping
  renderer.toneMappingExposure = 0.87
  const scene = new T.Scene()
  scene.background = new T.Color('#eeeae4')
  const camera = new T.PerspectiveCamera(28, 1, 10, 4000)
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
  key.position.set(-260, 430, 520)
  key.castShadow = true
  // Reaches the far corners of the country base at 0.37 mm per texel.
  key.shadow.mapSize.set(1536, 1152)
  key.shadow.camera = new T.OrthographicCamera(-285, 285, 190, -250, 300, 1100)
  key.shadow.normalBias = 0.42
  key.shadow.radius = 3
  key.shadow.intensity = 0.65
  const fill = new T.DirectionalLight(0xe5efff, 1.35)
  fill.position.set(4, 2, -3)
  scene.add(key, fill)
  const shadow = new T.Mesh(
    new T.PlaneGeometry(458, 219),
    new T.MeshBasicMaterial({
      map: contactShadow(),
      transparent: true,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.set(0, -116.2, 1)
  scene.add(shadow)
  const panel = bindPanel(canvas, camera, panelControls, current, onControl)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enableDamping = false
  orbit.maxTargetRadius = 125
  orbit.panSpeed = 0.85
  orbit.rotateSpeed = 0.65
  orbit.zoomSpeed = 0.9
  orbit.minDistance = 345
  const initial = new T.Vector3(0.485, 0.5, 1).normalize()
  const fit = 850
  // Slightly below the cabinet's centre, to frame the radio together with its base.
  const centre = new T.Vector3(0, -14, 0)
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
    if (country.show(r.country)) renderer.shadowMap.needsUpdate = true
    const elevation = (camera.position.y - orbit.target.y) / orbit.getDistance()
    // From above or below, the cabinet's diagonal can fill the vertical frame.
    // Reserve clearance for it without cancelling the user's zoom.
    const height = 350 + 115 * T.MathUtils.smoothstep(Math.abs(elevation), 0.02, 0.69)
    const span = Math.max(height, 480 / camera.aspect)
    camera.fov = 2 * T.MathUtils.radToDeg(Math.atan(span / (2 * fit)))
    camera.updateProjectionMatrix()
    shadow.material.opacity = country.shadow.material.opacity = T.MathUtils.smoothstep(elevation, 0.005, 0.14)
    renderer.render(scene, camera)
    if (animate) invalidate()
  }
  function invalidate() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function reset() {
    orbit.target.copy(centre)
    camera.position.copy(initial).multiplyScalar(fit).add(centre)
    orbit.update()
    invalidate()
  }
  const framing = canvas.parentElement!
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      frameHeight = framing.clientHeight
    if (!w || !h || !frameHeight) return
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(w, h, false)
    // Keep the default view above the controls and extend its lower edge when zooming.
    camera.setViewOffset(w, frameHeight, 0, 0, w, h)
    orbit.maxDistance = fit * 2.2
    orbit.update()
    invalidate()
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
  orbit.addEventListener('change', invalidate)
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
      orbit.removeEventListener('change', invalidate)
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
