import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import * as finish from './finishes'

// Millimetres. The cabinet faces +Z. Rear details use the same local axes on a rotated group.
type Part = T.Material
const surface = (color: string, roughness = 0.6, metalness = 0, map: T.Texture | null = null) =>
  new T.MeshStandardMaterial({ color, roughness, metalness, map })

function mesh(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: Part,
  x: number,
  y: number,
  z: number,
) {
  const m = new T.Mesh(geometry, material)
  m.position.set(x, y, z)
  parent.add(m)
  return m
}

function box(
  parent: T.Object3D,
  m: Part,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  r = 0,
) {
  return mesh(parent, r ? new RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d), m, x, y, z)
}

function disc(
  parent: T.Object3D,
  m: Part,
  r: number,
  d: number,
  x: number,
  y: number,
  z: number,
  front = r,
) {
  const cylinder = mesh(parent, new T.CylinderGeometry(front, r, d, 80), m, x, y, z)
  cylinder.rotation.x = Math.PI / 2
  return cylinder
}

function plane(parent: T.Object3D, m: Part, w: number, h: number, x: number, y: number, z: number) {
  return mesh(parent, new T.PlaneGeometry(w, h), m, x, y, z)
}

function repeated(
  parent: T.Object3D,
  geo: T.BufferGeometry,
  m: Part,
  count: number,
  place: (part: T.Object3D, index: number) => void,
) {
  const parts = new T.InstancedMesh(geo, m, count)
  const part = new T.Object3D()
  for (let i = 0; i < count; i++) {
    place(part, i)
    part.updateMatrix()
    parts.setMatrixAt(i, part.matrix)
  }
  parent.add(parts)
}

// Sweep a stepped profile around the aperture. Each board has its own grain direction
// and ends at an actual mitre, including on the sloped inside edge.
function frame(parent: T.Group, wood: Part) {
  const profile = [
    [0, -65],
    [0, 54],
    [0.7, 55],
    [9, 52.6],
    [10, 51.5],
    [10, 44],
    [10, -65],
    [0, -65],
  ]
  for (let side = 0; side < 4; side++) {
    const wide = side % 2 === 0
    const width = wide ? 165 : 105.5
    const height = wide ? 105.5 : 165
    const pos: number[] = [],
      uv: number[] = []
    let v = 0
    for (let j = 1; j < profile.length; j++) {
      const [a, z0] = profile[j - 1],
        [b, z1] = profile[j]
      const length = Math.hypot(a - b, z1 - z0)
      for (const [sign, t] of [
        [-1, 0],
        [-1, 1],
        [1, 0],
        [1, 0],
        [-1, 1],
        [1, 1],
      ]) {
        const inset = t ? b : a
        const x = sign * (width - inset)
        pos.push(x, height - inset, t ? z1 : z0)
        uv.push(0.5 + x / 350, (v + t * length) / 180 + side * 0.213)
      }
      v += length
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.computeVertexNormals()
    const board = mesh(parent, geo, wood, 0, 10.5, 0)
    board.rotation.z = (side * Math.PI) / 2
  }
}

function backPanel(parent: T.Group, dark: Part, steel: Part) {
  const back = new T.Group()
  back.rotation.y = Math.PI
  parent.add(back)
  const outline = new T.Shape()
  outline.moveTo(-154, 91)
  outline.lineTo(-150, 94.5)
  outline.lineTo(150, 94.5)
  outline.lineTo(154, 91)
  outline.lineTo(154, -84)
  outline.lineTo(148, -84)
  outline.lineTo(148, -94.5)
  outline.lineTo(-148, -94.5)
  outline.lineTo(-148, -84)
  outline.lineTo(-154, -84)
  outline.closePath()
  for (let y = 0; y < 10; y++)
    for (let x = 0; x < 27; x++) {
      const hole = new T.Path()
      hole.absarc((x - 13) * 10, 51 - y * 10, 1.9, 0, Math.PI * 2, false)
      outline.holes.push(hole)
    }
  const panel = new T.ExtrudeGeometry(outline, { depth: 2.5, bevelEnabled: false, curveSegments: 7 })
  const { position, uv, normal } = panel.attributes
  const shading = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / 308 + 0.5, position.getY(i) / 189 + 0.5)
    // The cut edges inside the ventilation holes receive little ambient light.
    const light = normal.getZ(i) > 0.9 ? 1 : 0.09
    shading.setXYZ(i, light, light, light)
  }
  panel.setAttribute('color', shading)
  box(back, dark, 310, 190, 2, 0, 10.5, 57.9)
  const fibre = surface('#ffffff', 0.96, 0, finish.rearBoard())
  fibre.vertexColors = true
  mesh(back, panel, fibre, 0, 10.5, 59)

  const slot = surface('#181715')
  function screw(x: number, y: number, z: number, r: number) {
    disc(back, slot, r + 0.5, 0.35, x, y, z)
    disc(back, steel, r, 1, x, y, z + 0.45, r * 0.87)
    for (let i = 0; i < 2; i++) {
      const cut = box(back, slot, r * 1.4, 0.48, 0.12, x, y, z + 1)
      cut.rotation.z = (i * Math.PI) / 2 + x * 0.25
    }
  }
  for (const x of [-123, 0, 123]) screw(x, 99, 61.7, 2.55)
  for (const x of [-150, 150]) screw(x, -78, 61.7, 2.55)
  const brass = surface('#c7ab75', 0.32, 0.73)
  box(back, slot, 43, 11, 2, -74, -103, 62.5, 0.8)
  for (const x of [-81, -67]) {
    disc(back, brass, 4.5, 1.3, x, -103, 64)
    disc(back, brass, 3.6, 2.3, x, -103, 65.8)
    box(back, dark, 6, 0.7, 0.22, x, -103, 67).rotation.z = x * 0.17
  }
  for (const x of [-91, -57]) screw(x, -103, 63.6, 1.65)
  box(back, slot, 10, 7, 2, 72, -98, 62.4, 1)
  disc(back, dark, 3.1, 4, 72, -98, 64)
  disc(back, slot, 1.65, 0.2, 72, -98, 66.1)
}

function controls(parent: T.Group, steel: Part, dark: Part) {
  const silver = surface('#d9d6cb', 0.29, 0.76)
  const chrome = surface('#eae9e4', 0.16, 0.92)
  const ivory = surface('#d5cbab', 0.47, 0.1)
  const cap = surface('#ffffff', 0.36, 0.58, finish.machinedCap())
  const ink = surface('#171513', 0.7)
  const shadow = new T.MeshBasicMaterial({
    map: finish.contactShadow(),
    transparent: true,
    opacity: 0.66,
    depthWrite: false,
  })
  function knob(y: number, r: number, d: number, mark: boolean) {
    const x = 120
    const z = 51
    disc(parent, dark, r + 0.65, 1.3, x, y, z)
    disc(parent, chrome, r, 1.7, x, y, z + 1.2, r - 0.65)
    disc(parent, steel, r - 0.9, d - 3, x, y, z + d / 2 + 0.55)
    const n = mark ? 68 : 112
    repeated(parent, new T.BoxGeometry(0.36, 0.44, d - 4), silver, n, (p, i) => {
      const a = (i * 2 * Math.PI) / n
      p.position.set(x + Math.cos(a) * (r - 0.94), y + Math.sin(a) * (r - 0.94), z + d / 2 + 0.55)
      p.rotation.z = a
    })
    disc(parent, chrome, r - 0.68, 1.3, x, y, z + d - 1.35, r - 1.32)
    disc(parent, silver, r - 1.32, 0.9, x, y, z + d - 0.4, r - 2.15)
    const rotor = new T.Group()
    parent.add(rotor)
    rotor.position.set(x, y, z + d)
    mesh(rotor, new T.CircleGeometry(r - 2.12, 80), cap, 0, 0, 0.08)
    box(rotor, ink, mark ? 0.84 : 1.15, mark ? 4 : 3, 0.18, 0, r - 3.5, 0.23, 0.08)
    return rotor
  }
  const tuning = knob(69, 18.4, 16, false)
  const tone = knob(-16, 10.25, 14, true)
  const volume = knob(-54, 10.25, 14, true)
  function slider(y: number) {
    box(parent, steel, 31.8, 13.5, 1.15, 120, y, 50.8, 0.55)
    box(parent, ink, 30.4, 12.4, 1.4, 120, y, 51.1, 0.7)
    const thumb = new T.Group()
    parent.add(thumb)
    thumb.position.set(120, y, 54.2)
    box(thumb, ivory, 23.7, 10.5, 6.5, 0, 0, 0, 0.9)
    repeated(thumb, new T.BoxGeometry(0.53, 9.1, 0.7), ivory, 18, (p, i) => {
      p.position.set((i - 8.5) * 1.21, 0, 3.32)
    })
    box(thumb, dark, 0.68, 6, 0.35, 0, 1.6, 3.74)
    return thumb
  }
  const band = slider(34)
  const loudness = slider(13.4)
  // The glass sits in front of the pointer, with a separate recessed printed scale.
  box(parent, chrome, 41, 175, 2, 72, 14, 50.5, 0.9)
  box(parent, ink, 39, 174, 2, 72, 14, 51, 0.9)
  box(parent, silver, 38, 173, 0.8, 72, 14, 51.8, 0.4)
  const scale = surface('#fff', 0.63, 0, finish.dial())
  box(parent, ink, 35.8, 146, 0.9, 72, 9, 52.4, 0.4)
  plane(parent, scale, 35, 145, 72, 9, 52.91)
  scale.emissiveMap = scale.map
  scale.emissive.set('#ffcc88')
  const pointer = surface('#ffdf98')
  pointer.emissive.set('#ff9225')
  const needle = box(parent, pointer, 34, 1.25, 0.8, 72, 27, 53.9, 0.2)
  box(needle, chrome, 34, 0.34, 0.2, 0, 0.42, 0.5)
  const glass = new T.MeshPhysicalMaterial({
    color: 0xc9ced0,
    transparent: true,
    opacity: 0.065,
    roughness: 0.095,
    metalness: 0.28,
    clearcoat: 1,
    depthWrite: false,
  })
  box(parent, glass, 35.4, 145.8, 1.8, 72, 9, 55.6, 0.8)
  // Printed scale heading on the silver top cap.
  const heading = finish.bandNames()
  plane(parent, surface('#e4e2dc', 0.51, 0.37, heading), 37.8, 17.5, 72, 93.2, 52.29)
  for (const [x, y, r] of [
    [120, 69, 19],
    [120, -16, 11],
    [120, -54, 11],
  ]) {
    plane(parent, shadow, 2.5 * r, 2.2 * r, x + 1, y - 2, 50.56)
  }
  return { tuning, volume, tone, band, loudness, needle, scale, pointer }
}

export function buildSony() {
  const radio = new T.Group()
  const wood = surface('#ffffff', 0.57, 0.025, finish.walnut())
  wood.bumpMap = wood.map
  wood.bumpScale = 0.11
  const dark = surface('#2a221c', 0.63)
  const steel = surface('#a6a39a', 0.36, 0.68)
  const edge = surface('#e3dfd1', 0.23, 0.81)
  frame(radio, wood)
  box(radio, dark, 310.4, 190.4, 94, 0, 10.5, -3)
  box(radio, wood, 309, 10, 2, 0, -79, 44.1)
  // Dark moulded plinth, inset underside and four rubber pads.
  box(radio, dark, 318, 17.5, 119, 0, -104, 3, 1.7)
  box(radio, surface('#43382d'), 317, 2, 118, 0, -111.6, 3, 0.7)
  const rubber = surface('#191817')
  for (const x of [-135, 135])
    for (const z of [-41, 44]) {
      const pad = disc(radio, rubber, 7, 3.4, x, -114.3, z)
      pad.rotation.x = 0
    }
  box(radio, dark, 302, 182, 6, 0, 14, 45, 3)
  box(radio, edge, 300, 180, 9, 0, 14, 45, 4.4)
  box(radio, dark, 296.8, 176.8, 7, 0, 14, 46.5, 3.5)
  const panel = surface('#e4e2dc', 0.51, 0.37, finish.fascia())
  box(radio, panel, 100, 176, 4, 99, 14, 48.5, 2)
  const cloth = surface('#d1c4bd', 0.97, 0, finish.linen())
  cloth.bumpMap = cloth.map
  cloth.bumpScale = 0.4
  box(radio, cloth, 194, 174, 12, -50, 14, 47, 5.7)
  plane(
    radio,
    new T.MeshBasicMaterial({ map: finish.speakerShade(), transparent: true, depthWrite: false }),
    193,
    173,
    -50,
    14,
    53.06,
  )
  box(radio, dark, 1.7, 173, 3, 48, 14, 51, 0.6)
  const badge = finish.badge()
  const lettering = surface('#ffe2a1', 0.27, 0.65, badge)
  lettering.alphaTest = 0.4
  const outline = surface('#19140f', 0.8, 0, badge)
  outline.alphaTest = 0.25
  plane(radio, outline, 44, 11, -110, 75.4, 53.25)
  plane(radio, lettering, 43, 10, -110, 76, 54.1)
  const panelControls = controls(radio, steel, dark)
  backPanel(radio, dark, steel)
  return { radio, panelControls, cloth, wood }
}
