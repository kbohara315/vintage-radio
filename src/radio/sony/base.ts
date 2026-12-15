import * as T from 'three'
import bases from '../../data/country-bases.json'
import { baseShadow } from './finishes'

// Written by scripts/build-country-bases.mjs. Sizes are in scene millimetres, north is -Z.
// p: parts, each an outline then its holes, as x,z steps in half millimetres.
// e: relief nodes over the w x d box, c to a row, base 36. h: height of the tallest one.
type Base = { w: number; d: number; c: number; h: number; e: string; p: number[][][] }
const BASES: Partial<Record<string, Base>> = bases

// The slab fills the gap under the plinth, so the radio's pads stand in it or, where a narrow
// country leaves them uncovered, on the same ground beside it.
const GROUND = -116.1
const TRIM = -113.6
const TOP = -112.95
const FOOT = { x: 159, z: 59.5, centre: 3 }
const STEP = 4.5
// Bring the northern edge close to the radio rear foot so the map reads in front.
const FOREGROUND = 66
const MAX_DIMENSION = 500

// Shape coordinates: y points north, and is turned to -Z once the geometry is built.
function decode(ring: number[]) {
  const points: T.Vector2[] = []
  let x = 0
  let z = 0
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i] / 2
    z += ring[i + 1] / 2
    points.push(new T.Vector2(x, -z))
  }
  return points
}

function slab(shapes: T.Shape[], from: number, to: number) {
  const geometry = new T.ExtrudeGeometry(shapes, { depth: to - from, bevelEnabled: false })
  const { uv } = geometry.attributes
  // Same grain scale as the cabinet boards.
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 350, uv.getY(i) / 180)
  return geometry.rotateX(-Math.PI / 2).translate(0, from, 0)
}

function plateau(shapes: T.Shape[]) {
  const geometry = new T.ShapeGeometry(shapes).rotateX(-Math.PI / 2).translate(0, TOP, 0)
  const { count } = geometry.attributes.position
  return geometry.setAttribute('relief', new T.BufferAttribute(new Float32Array(count), 1))
}

// Weights of a cubic B-spline, which rounds the coarse nodes into carved slopes.
const spline = (t: number) => [
  (1 - t) ** 3 / 6,
  (3 * t ** 3 - 6 * t ** 2 + 4) / 6,
  (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6,
  t ** 3 / 6,
]

/** Low relief rising out of the plateau, leaving a flat margin along every coast. */
type Foot = { x: number; z: number; centre: number }

function terrain({ w, d, c, h, e }: Base, rings: T.Vector2[][], foot: Foot) {
  const nx = Math.ceil(w / STEP)
  const nz = Math.ceil(d / STEP)
  const row = nx + 1
  const count = row * (nz + 1)
  const land = new Uint8Array(count)
  for (let j = 0; j <= nz; j++) {
    const y = d / 2 - (j / nz) * d
    const coasts: number[] = []
    for (const ring of rings)
      ring.forEach((b, i) => {
        const a = ring.at(i - 1)!
        if (a.y > y !== b.y > y) coasts.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x))
      })
    coasts.sort((a, b) => a - b)
    let crossed = 0
    for (let i = 0; i <= nx; i++) {
      while (coasts[crossed] < (i / nx - 0.5) * w) crossed++
      land[j * row + i] = crossed % 2
    }
  }
  const coastal = (i: number, j: number) => {
    if (!i || !j || i === nx || j === nz) return true
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++) if (!land[(j + b) * row + i + a]) return true
    return false
  }
  const nodes = Uint8Array.from(e, (level) => parseInt(level, 36))
  const rows = nodes.length / c
  function height(u: number, v: number) {
    const x = Math.floor(u * (c - 1))
    const z = Math.floor(v * (rows - 1))
    const wx = spline(u * (c - 1) - x)
    const wz = spline(v * (rows - 1) - z)
    let sum = 0
    for (let b = 0; b < 4; b++)
      for (let a = 0; a < 4; a++)
        sum +=
          wz[b] *
          wx[a] *
          nodes[
            T.MathUtils.clamp(z + b - 1, 0, rows - 1) * c + T.MathUtils.clamp(x + a - 1, 0, c - 1)
          ]
    return (sum / 35) * h
  }
  const position = new Float32Array(count * 3)
  const relief = new Float32Array(count)
  const index: number[] = []
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const n = j * row + i
      const x = (i / nx - 0.5) * w
      const z = (j / nz - 0.5) * d
      let y = TOP
      if (land[n]) {
        relief[n] = height(i / nx, j / nz)
        // Keep the ground level under the radio and rising gently away from it.
        const away = Math.hypot(
          Math.max(0, Math.abs(x) - foot.x),
          Math.max(0, Math.abs(z - foot.centre) - foot.z),
        )
        y += coastal(i, j) ? -0.4 : 0.15 + relief[n] * T.MathUtils.smoothstep(away, 4, 55)
      }
      position.set([x, y, z], n * 3)
      if (i < nx && j < nz && land[n] && land[n + 1] && land[n + row] && land[n + row + 1])
        index.push(n, n + row, n + 1, n + 1, n + row, n + row + 1)
    }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(position, 3))
  geometry.setAttribute('relief', new T.BufferAttribute(relief, 1))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

// Contours and the radio's contact shade are computed per pixel: sharp at any zoom, no textures.
function carved(foot: T.Vector3) {
  const material = new T.MeshStandardMaterial({ color: '#d9ceb8', roughness: 0.64, metalness: 0.06 })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFoot = { value: foot }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float relief;\nvarying vec3 vLand;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLand = vec3(position.x, relief, position.z);',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLand;\nuniform vec3 uFoot;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float level = vLand.y / 1.2;
        float slope = fwidth(level);
        float groove = smoothstep(0.5, 1.4, abs(fract(level) - 0.5) / max(slope, 0.0001));
        // Let lines go before they crowd together at a distance.
        groove = mix(groove, 1.0, smoothstep(0.2, 0.5, slope));
        vec2 beyond = abs(vLand.xz - vec2(0.0, ${foot.z.toFixed(1)}))
          - vec2(${foot.x.toFixed(1)}, ${foot.y.toFixed(1)});
        float daylight = smoothstep(-8.0, 34.0, length(max(beyond, 0.0)));
        diffuseColor.rgb *= mix(vec3(0.66, 0.55, 0.43), vec3(1.0), groove);
        diffuseColor.rgb *= mix(vec3(0.3, 0.26, 0.22), vec3(1.0), daylight);`,
      )
  }
  return material
}

/** The country-shaped base. Meshes and materials are fixed; only geometry follows the country. */
export function buildBase(wood: T.Material) {
  const base = new T.Group()
  base.position.z = FOREGROUND
  const footValues = new T.Vector3(FOOT.x, FOOT.z, FOOT.centre)
  function part<M extends T.Material>(material: M) {
    const mesh = new T.Mesh(new T.BufferGeometry(), material)
    mesh.receiveShadow = true
    base.add(mesh)
    return mesh
  }
  const edge = part(wood)
  const trim = part(new T.MeshStandardMaterial({ color: '#b8975f', roughness: 0.36, metalness: 0.75 }))
  const ivory = carved(footValues)
  const top = part(ivory)
  const hills = part(ivory)
  hills.castShadow = true
  const shadow = part(new T.MeshBasicMaterial({ transparent: true, depthWrite: false }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = GROUND - 0.2
  let shown: string | undefined

  function swap(mesh: T.Mesh, geometry: T.BufferGeometry) {
    mesh.geometry.dispose()
    mesh.geometry = geometry
  }
  /** Returns whether the base changed. A country without an outline simply has no base. */
  function show(country: string) {
    if (country === shown) return false
    shown = country
    const data = BASES[country]
    base.visible = Boolean(data)
    if (!data) return true
    const scale = Math.max(1, MAX_DIMENSION / Math.max(data.w, data.d))
    base.scale.set(scale, 1, scale)
    footValues.set(FOOT.x / scale, FOOT.z / scale, (FOOT.centre - FOREGROUND) / scale)
    const parts = data.p.map((rings) => rings.map(decode))
    const shapes = parts.map(([outline, ...holes]) => {
      const shape = new T.Shape(outline)
      shape.holes = holes.map((hole) => new T.Path(hole))
      return shape
    })
    const rings = parts.flat()
    swap(edge, slab(shapes, GROUND, TRIM))
    // Stops just short of the top so that the two faces never share a plane.
    swap(trim, slab(shapes, TRIM, TOP - 0.2))
    swap(top, plateau(shapes))
    swap(hills, terrain(data, rings, { x: footValues.x, z: footValues.y, centre: footValues.z }))
    const { map, size } = baseShadow(data.w, data.d, rings)
    swap(shadow, new T.PlaneGeometry(...size))
    shadow.material.map?.dispose()
    shadow.material.map = map
    shadow.material.needsUpdate = true
    return true
  }
  return { base, shadow, show }
}
