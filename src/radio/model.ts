import { N_BARS } from '../types'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { face, paint, scale, walnut, weave } from './materials'

export function buildRoom() {
  const scene = new T.Scene()
  const matte = (color: string, map: T.Texture | null = null) =>
    new T.MeshStandardMaterial({ color, map })
  const brass = new T.MeshStandardMaterial({ color: 0xe5ae64, roughness: 0.29, metalness: 0.46 })
  const black = matte('#201c19')
  const grain = walnut()
  const wood = matte('#ffffff', grain)
  function put<M extends T.Material>(
    geo: T.BufferGeometry,
    m: M,
    x: number,
    y: number,
    z: number,
    parent: T.Object3D = scene,
  ) {
    const mesh = new T.Mesh(geo, m)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  const box = (w: number, h: number, d: number, m: T.Material, x: number, y: number, z: number, r = 0) =>
    put(r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), m, x, y, z)
  const disc = (radius: number, h: number, m: T.Material, x: number, y: number, z: number) =>
    put(new T.CylinderGeometry(radius, radius, h, 64), m, x, y, z)
  const plane = (w: number, h: number, map: T.Texture, x: number, y: number, z: number) =>
    put(new T.PlaneGeometry(w, h), matte('#ffffff', map), x, y, z)
  scene.background = new T.Color('#1c2928')
  scene.add(new T.HemisphereLight(0xfff0d9, 0xb39583, 0.83))
  const key = new T.DirectionalLight(0xffecd8, 1.65)
  key.position.set(-4, 6, 5)
  scene.add(key)
  const rim = new T.DirectionalLight(0xa1dafa, 1.4)
  rim.position.set(4, 4, -3)
  scene.add(rim)
  box(100, 60, 0.2, matte('#284043'), 0, 2, -5)
  const table = matte('#ae8e72', grain)
  for (let i = 0; i < 12; i++) box(40, 0.22, 1.49, table, 0, -0.11, i * 1.5 - 4.5, 0.015)
  const shadow = paint(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128)
    g.addColorStop(0, '#000')
    g.addColorStop(0.57, '#000c')
    g.addColorStop(1, '#0000')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  function shade(x: number, z: number, w: number, d: number) {
    put(
      new T.PlaneGeometry(w, d),
      new T.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false }),
      x,
      0.006,
      z,
    ).rotation.x = -Math.PI / 2
  }
  shade(0.23, -0.15, 9, 3.9)
  shade(-4.5, -1, 2.6, 2.6)
  const glow = paint(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128)
    g.addColorStop(0, '#ffb256')
    g.addColorStop(1, '#ff992200')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  // A soft pool of light on the wall behind the lampshade.
  put(
    new T.PlaneGeometry(9, 9),
    new T.MeshBasicMaterial({
      map: glow,
      blending: T.AdditiveBlending,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
    -4.5,
    3,
    -4.88,
  )
  // Pleated reading lamp
  disc(0.79, 0.12, black, -4.5, 0.06, -1)
  disc(0.7, 0.09, brass, -4.5, 0.16, -1)
  disc(0.074, 3.2, brass, -4.5, 1.8, -1)
  const linen = paint(512, 256, (c) => {
    for (let x = 0; x < 512; x++) {
      c.fillStyle = 'hsl(37 96% ' + (75 + 9 * Math.sin((x * Math.PI) / 4)) + '%)'
      c.fillRect(x, 0, 1, 256)
    }
  })
  put(
    new T.CylinderGeometry(0.73, 1.22, 1.65, 64),
    new T.MeshBasicMaterial({ map: linen }),
    -4.5,
    3.45,
    -1,
  )
  for (const [r, y] of [
    [0.74, 4.28],
    [1.23, 2.63],
  ])
    disc(r, 0.04, brass, -4.5, y, -1)
  const lamp = new T.PointLight(0xffad55, 58, 10)
  lamp.position.set(-4.5, 2.54, -1)
  scene.add(lamp)
  // Framed mountain print and stacked books
  box(5, 3.4, 0.14, wood, 3.4, 4.4, -4.77, 0.04)
  plane(
    4.8,
    3.2,
    paint(768, 512, (c) => {
      c.fillStyle = '#ead9b6'
      c.fillRect(0, 0, 768, 512)
      c.fillStyle = '#789898'
      c.fillRect(40, 40, 688, 432)
      c.fillStyle = '#f4bd75'
      c.beginPath()
      c.arc(513, 175, 74, 0, Math.PI * 2)
      c.fill()
      ;['#4b7076', '#30484a', '#1c3233'].forEach((color, i) => {
        c.fillStyle = color
        c.beginPath()
        c.moveTo(40, 472)
        for (let x = 40; x <= 728; x += 8)
          c.lineTo(x, 230 + 78 * i + 62 * Math.sin(x * 0.018 + i * 4) + Math.random() * 14)
        c.lineTo(728, 472)
        c.fill()
      })
    }),
    3.4,
    4.4,
    -4.69,
  )
  shade(4.6, -1, 4, 3)
  ;['#723424', '#2a4b44', '#906430'].forEach((color, i) => {
    const cover = matte(color)
    const x = 4.65 + i * 0.1,
      y = 0.16 + i * 0.32
    box(2.35, 0.31, 1.6, cover, x, y, -1, 0.05)
    box(2.25, 0.21, 1.58, matte('#cab48e'), x + 0.04, y, -0.96)
  })
  // Cabinet, inset fascia and grille
  for (const x of [-2.4, 2.4]) for (const z of [-0.45, 0.45]) disc(0.24, 0.2, black, x, 0.1, z)
  box(6, 3.24, 1.6, wood, 0, 1.78, 0, 0.22)
  box(5.63, 2.87, 0.1, brass, 0, 1.78, 0.794, 0.05)
  box(5.56, 2.8, 0.1, black, 0, 1.78, 0.81, 0.045)
  const grille = plane(2.68, 2.7, weave(), -1.39, 1.78, 0.866)
  box(0.045, 2.77, 0.05, brass, -0.02, 1.78, 0.87)
  plane(2.7, 2.7, face(), 1.38, 1.78, 0.867)
  for (const x of [-1.65, 1.65]) {
    box(0.19, 0.46, 0.26, brass, x, 3.59, 0, 0.045)
    box(0.35, 0.065, 0.42, black, x, 3.41, 0, 0.03)
  }
  box(3.55, 0.19, 0.32, black, 0, 3.84, 0, 0.085)
  box(2.52, 0.89, 0.11, brass, 1.38, 2.31, 0.91, 0.05)
  box(2.48, 0.85, 0.1, black, 1.38, 2.31, 0.93, 0.04)
  const scales = { FM: scale('FM'), AM: scale('AM') }
  const dial = plane(2.4, 0.76, scales.FM, 1.38, 2.31, 0.983)
  dial.material.emissive.set('#ffedc6')
  dial.material.emissiveMap = scales.FM
  const needle = box(0.023, 0.74, 0.015, new T.MeshBasicMaterial({ color: 0xff4824 }), 1, 2.31, 1)
  put(
    new T.PlaneGeometry(2.42, 0.77),
    new T.MeshPhongMaterial({ transparent: true, opacity: 0.075, shininess: 70 }),
    1.38,
    2.31,
    1.015,
  )
  const led = put(new T.SphereGeometry(0.052), new T.MeshBasicMaterial(), 2.47, 2.91, 0.88)
  const hits: T.Mesh[] = []
  function target(name: string, x: number, w: number, h: number) {
    const hit = box(w, h, 0.42, new T.MeshBasicMaterial({ visible: false }), x, 1.185, 1.08)
    hit.name = name
    hits.push(hit)
  }
  const cap = paint(256, 256, (c) => {
    const g = c.createConicGradient(0.3, 128, 128)
    ;['#926337', '#ffe3a4', '#a27239', '#e9b969', '#fff0c6', '#926337'].forEach((v, i) =>
      g.addColorStop(i / 5, v),
    )
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  function knob(x: number, name: string) {
    target(name, x, 0.95, 1.1)
    for (const [r, z, m] of [
      [0.41, 0.92, black],
      [0.385, 0.974, brass],
      [0.35, 1.046, black],
    ] as const) {
      disc(r, 0.13, m, x, 1.185, z).rotation.x = Math.PI / 2
    }
    const rotor = put(new T.CircleGeometry(0.319, 64), matte('#ffffff', cap), x, 1.185, 1.115)
    put(new T.BoxGeometry(0.032, 0.145, 0.01), black, 0, 0.235, 0.006, rotor)
    return rotor
  }
  const volume = knob(0.54, 'volume'),
    tuning = knob(2.22, 'tuning')
  target('band', 1.38, 0.7, 0.88)
  box(0.615, 0.25, 0.09, brass, 1.38, 1.18, 0.92, 0.04)
  box(0.575, 0.21, 0.09, black, 1.38, 1.18, 0.94, 0.04)
  const slider = box(0.235, 0.19, 0.16, brass, 1.53, 1.18, 1.026, 0.035)
  // Reuse the skyline spectrum as a single draw call behind the speaker weave.
  const bars = new T.InstancedMesh(
    new T.PlaneGeometry(0.06, 1),
    new T.MeshBasicMaterial({
      color: 0xffbd63,
      transparent: true,
      opacity: 0.53,
      blending: T.AdditiveBlending,
    }),
    N_BARS,
  )
  bars.frustumCulled = false
  scene.add(bars)
  return { bars, scene, hits, volume, tuning, slider, led, needle, dial, scales, grille }
}
