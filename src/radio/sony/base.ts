import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js'
import { baseShadow } from './finishes'

// Written by scripts/build-country-bases.mjs. North is -Z. Outlines and holes are
// delta encoded in half millimetres, relief samples are base 36, c to a row.
type Base = { w: number; d: number; c: number; h: number; e: string; p: number[][][] }
// Loaded on first use, so the relief data stays out of the entry chunk.
let BASES: Partial<Record<string, Base>> | undefined
const RETRY_MS = 10_000
const LENGTH = 1320
const STEP = 5
const TOP = -116 // undersides of the four rubber pads
const TRIM = TOP - 4
const APRON = TOP - 42
const FLOOR = APRON - 106
const noise = new ImprovedNoise()
// Most outlines (p.length) of any country in country-bases.json; sizes the instanced legs.
const MAX_PARTS = 36
type Support = { x: number; z: number; size: number }

// Shape coordinates: y points north, and is turned to -Z once the geometry is built.
function decode(ring: number[], scale: number) {
  const points: T.Vector2[] = []
  let x = 0
  let z = 0
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i] / 2
    z += ring[i + 1] / 2
    points.push(new T.Vector2(x * scale, -z * scale))
  }
  // Ease the sharp corners of the simplified coastline like a routed wood edge.
  return points.flatMap((p, i) => [
    p.clone().lerp(points.at(i - 1)!, 0.18),
    p.clone().lerp(points[(i + 1) % points.length], 0.18),
  ])
}

function slab(shapes: T.Shape[], from: number, to: number, bevel: number) {
  const geometry = new T.ExtrudeGeometry(shapes, {
    depth: to - from - 2 * bevel,
    bevelSize: bevel,
    bevelOffset: from === TRIM ? 2.6 : 1.6,
    bevelThickness: bevel,
    bevelSegments: 2,
  })
  // Run the cabinet's walnut grain vertically down the edge.
  const { uv, normal } = geometry.attributes
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i)
    if (Math.abs(normal.getZ(i)) < 0.99) uv.setXY(i, v / 350, u / 180)
    else uv.setXY(i, u / 350, v / 180)
  }
  return geometry.rotateX(-Math.PI / 2).translate(0, from + bevel, 0)
}

function plateau(shapes: T.Shape[]) {
  const geometry = new T.ShapeGeometry(shapes).rotateX(-Math.PI / 2).translate(0, TOP, 0)
  const { count } = geometry.attributes.position
  return geometry.setAttribute('relief', new T.BufferAttribute(new Float32Array(count), 1))
}

// Rasterise once per selection. Two passes give the clearance from the nearest
// coast in grid cells, shared by placement and the falloff of the relief.
function survey(w: number, d: number, rings: T.Vector2[][]) {
  const nx = Math.ceil(w / STEP)
  const nz = Math.ceil(d / STEP)
  const row = nx + 1
  const shore = new Uint16Array(row * (nz + 1))
  for (let j = 1; j < nz; j++) {
    const y = d / 2 - (j / nz) * d
    const coasts: number[] = []
    for (const ring of rings)
      ring.forEach((b, i) => {
        const a = ring.at(i - 1)!
        if (a.y > y !== b.y > y) coasts.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x))
      })
    coasts.sort((a, b) => a - b)
    let crossed = 0
    for (let i = 1; i < nx; i++) {
      while (coasts[crossed] < (i / nx - 0.5) * w) crossed++
      const n = j * row + i
      if (crossed % 2) shore[n] = 1 + Math.min(shore[n - 1], shore[n - row])
    }
  }
  for (let n = row * nz - 1; n >= row; n--)
    shore[n] = Math.min(shore[n], 1 + shore[n + 1], 1 + shore[n + row])
  const xAt = (n: number) => ((n % row) / nx - 0.5) * w
  const zAt = (n: number) => (Math.floor(n / row) / nz - 0.5) * d
  // Prefer the middle, then move inland where a bay or a narrow strip would
  // leave the radio unsupported. Sample across the full width of its plinth.
  let best = -Infinity
  let seat = 0
  for (let j = 1; j < nz; j += 3)
    for (let i = 1; i < nx; i += 3) {
      const n = j * row + i
      if (!shore[n]) continue
      let score = -Math.hypot(xAt(n), zAt(n) + 30)
      for (let a = -30; a <= 30; a += 10)
        for (let b = -10; b <= 10; b += 10)
          if (i + a >= 0 && i + a <= nx) score += 8 * Math.min(5, shore[n + a + b * row] ?? 0)
      if (score > best) {
        best = score
        seat = n
      }
    }
  const cx = xAt(seat),
    cz = zAt(seat)
  const x = (n: number) => xAt(n) - cx
  const z = (n: number) => zAt(n) - cz
  const needsShelf = [-27, 27].some((a) =>
    [-8, 9].some((b) => {
      const col = (seat % row) + a
      return col < 0 || col > nx || (shore[seat + b * row + a] ?? 0) < 4
    }),
  )
  // Spread short, eased block feet along the long axis and across the depth.
  const feet: Support[] = []
  for (const along of [-0.36, 0, 0.36])
    for (const across of [0.23, -0.23]) {
      let pick = -1
      let score = -Infinity
      for (let n = 0; n < shore.length; n += 3) {
        if (shore[n] < 5) continue
        const dx = xAt(n) - w * (w > d ? along : across)
        const dz = zAt(n) - d * (w > d ? across : along)
        const value = 14 * Math.min(16, shore[n]) - Math.hypot(dx, dz)
        if (value > score) {
          pick = n
          score = value
        }
      }
      if (pick < 0 || feet.some((f) => Math.hypot(f.x - x(pick), f.z - z(pick)) < 175)) continue
      feet.push({ x: x(pick), z: z(pick), size: Math.min(94, shore[pick] * STEP * 1.2) })
    }
  for (const ring of rings) for (const point of ring) point.set(point.x - cx, point.y + cz)
  return { nx, nz, row, shore, x, z, feet, cx, cz, needsShelf }
}

// An isolated island can miss all six main supports. Place a smaller one under
// its widest triangle, so even islets narrower than the terrain grid are grounded.
function supportIsland(outer: T.Vector2[], feet: Support[]) {
  for (const { x, z } of feet) {
    let inside = false
    for (let i = 0; i < outer.length; i++) {
      const a = outer.at(i - 1)!,
        b = outer[i]
      if (a.y > -z !== b.y > -z && x < a.x + ((-z - a.y) / (b.y - a.y)) * (b.x - a.x))
        inside = !inside
    }
    if (inside) return
  }
  let best: Support | undefined
  for (const [i, j, k] of T.ShapeUtils.triangulateShape(outer, [])) {
    const a = outer[i],
      b = outer[j],
      c = outer[k]
    const u = b.distanceTo(c),
      v = c.distanceTo(a),
      w = a.distanceTo(b)
    const p = u + v + w
    const size = Math.abs((a.x - c.x) * (b.y - c.y) - (a.y - c.y) * (b.x - c.x)) / p
    if (!best || size > best.size)
      best = { x: (a.x * u + b.x * v + c.x * w) / p, z: -(a.y * u + b.y * v + c.y * w) / p, size }
  }
  if (best) feet.push({ ...best, size: T.MathUtils.clamp(best.size * 1.4, 6, 80) })
}

// Weights of a cubic B-spline, which rounds the coarse nodes into carved slopes.
const spline = (t: number) => [
  (1 - t) ** 3 / 6,
  (3 * t ** 3 - 6 * t ** 2 + 4) / 6,
  (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6,
  t ** 3 / 6,
]

function terrain({ c, h, e }: Base, { nx, nz, row, shore, x, z }: ReturnType<typeof survey>) {
  const nodes = Uint8Array.from(e, (level) => parseInt(level, 36))
  const rows = nodes.length / c
  const weights = (steps: number, samples: number) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = (i / steps) * (samples - 1)
      return spline(t % 1).map((weight, k) => ({
        weight,
        index: T.MathUtils.clamp(Math.floor(t) + k - 1, 0, samples - 1),
      }))
    })
  const columns = weights(nx, c),
    lines = weights(nz, rows)
  const position = new Float32Array(shore.length * 3)
  const relief = new Float32Array(shore.length)
  const index: number[] = []
  for (let j = 1; j < nz; j++)
    for (let i = 1; i < nx; i++) {
      const n = j * row + i
      if (!shore[n]) continue
      const px = x(n),
        pz = z(n)
      let level = 0
      for (const b of lines[j])
        for (const a of columns[i]) level += b.weight * a.weight * nodes[b.index * c + a.index]
      // Finer ridges are procedural, strongest on the high ground of the bundled height map.
      const ridge =
        Math.abs(noise.noise(px / 52, pz / 40, 7)) +
        0.45 * Math.abs(noise.noise(px / 19, pz / 16, 11))
      const away = Math.hypot(Math.max(0, Math.abs(px) - 165), Math.max(0, Math.abs(pz) - 66))
      const rise =
        (level / 35) ** 1.35 *
        h *
        11 *
        Math.max(0.22, 1.22 - 0.95 * ridge) *
        T.MathUtils.smoothstep(shore[n], 2, 11) *
        T.MathUtils.smoothstep(away, 0, 85)
      relief[n] = rise
      position.set([px, TOP + (shore[n] <= 2 ? -0.5 : 0.1 + rise), pz], n * 3)
      if (shore[n + 1] && shore[n + row] && shore[n + row + 1])
        index.push(n, n + row, n + 1, n + 1, n + row, n + row + 1)
    }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(position, 3))
  geometry.setAttribute('relief', new T.BufferAttribute(relief, 1))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

// Contours and the radio's contact shade are computed per pixel, sharp at any zoom.
function carved() {
  const material = new T.MeshStandardMaterial({ color: '#f1ddc1', roughness: 0.86 })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float relief;\nvarying vec3 vLand;\nvarying vec3 vSlope;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLand = vec3(position.x, relief, position.z); vSlope = normal;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLand;\nvarying vec3 vSlope;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Raking light on the carved slopes, independent of the cabinet fill.
        float rake = dot(normalize(vSlope), normalize(vec3(-1.0, 0.28, -0.15)));
        float shade = smoothstep(-0.35, 0.36, rake) * mix(0.62, 1.0, vSlope.y);
        diffuseColor.rgb *= mix(vec3(0.31, 0.23, 0.17), vec3(1.04), shade);
        float level = vLand.y / 3.4;
        float slope = fwidth(level);
        float groove = smoothstep(0.0, 1.0, abs(fract(level) - 0.5) / max(slope, 0.0001));
        groove = mix(groove, 1.0, smoothstep(0.24, 0.56, slope));
        vec2 beyond = abs(vLand.xz - vec2(0.0, 3.0)) - vec2(159.0, 59.5);
        float daylight = smoothstep(-4.0, 29.0, length(max(beyond, 0.0)));
        diffuseColor.rgb *= mix(vec3(0.85, 0.76, 0.64), vec3(1.0), groove);
        diffuseColor.rgb *= mix(vec3(0.32, 0.25, 0.18), vec3(1.0), daylight);`,
      )
  }
  return material
}

export function buildBase(wood: T.Material, loaded: () => void) {
  const base = new T.Group()
  function part<M extends T.Material>(material: M) {
    const mesh = new T.Mesh(new T.BufferGeometry(), material)
    mesh.receiveShadow = true
    base.add(mesh)
    return mesh
  }
  const edge = part(wood)
  const trim = part(
    new T.MeshStandardMaterial({ color: '#eeb451', roughness: 0.28, metalness: 0.73 }),
  )
  const ivory = carved()
  const top = part(ivory)
  const hills = part(ivory)
  hills.castShadow = edge.castShadow = true
  const block = new RoundedBoxGeometry(1, 1, 1, 3, 0.13)
  const uv = block.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 0.32, uv.getX(i) * 0.55)
  const legs = new T.InstancedMesh(block, wood, 6 + MAX_PARTS)
  legs.receiveShadow = true
  legs.count = 0
  // Short walnut bridge for narrow countries where the radio would overhang.
  const shelf = new T.Mesh(new RoundedBoxGeometry(318, 18, 119, 2, 3), wood)
  shelf.position.set(0, TOP - 9.3, 3)
  shelf.receiveShadow = true
  shelf.visible = false
  base.add(legs, shelf)
  const shadow = part(new T.MeshBasicMaterial({ transparent: true, depthWrite: false }))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = FLOOR
  const outline: T.Vector3[] = []
  let shown: string | undefined

  function swap(mesh: T.Mesh, geometry: T.BufferGeometry) {
    mesh.geometry.dispose()
    mesh.geometry = geometry
  }
  let loading = false
  function load() {
    loading = true
    import('../../data/country-bases.json').then(
      (module) => {
        BASES = module.default
        loaded()
      },
      () => {
        setTimeout(() => {
          loading = false
          loaded() // redraws, and show() tries again if the table is still wanted
        }, RETRY_MS)
      },
    )
  }
  function show(country: string) {
    if (!BASES) {
      if (!loading) load()
      return false
    }
    if (country === shown) return false
    shown = country
    const data = BASES[country]
    const fits = data !== undefined && data.p.length <= MAX_PARTS
    if (data && !fits) console.error(`${country}: ${data.p.length} outlines exceed MAX_PARTS`)
    base.visible = fits
    outline.length = 0
    if (!data || !fits) return true
    const scale = LENGTH / Math.max(data.w, data.d)
    const w = data.w * scale,
      d = data.d * scale
    const parts = data.p.map((rings) => rings.map((ring) => decode(ring, scale)))
    const rings = parts.flat()
    const grid = survey(w, d, rings)
    shelf.visible = grid.needsShelf
    const shapes = parts.map(([outer, ...holes]) => {
      supportIsland(outer, grid.feet)
      for (const p of outer) {
        outline.push(new T.Vector3(p.x, TOP, -p.y), new T.Vector3(p.x, APRON, -p.y))
      }
      const shape = new T.Shape(outer)
      shape.holes = holes.map((hole) => new T.Path(hole))
      return shape
    })
    swap(edge, slab(shapes, APRON, TRIM, 1))
    swap(trim, slab(shapes, TRIM, TOP - 0.25, 1.7))
    swap(top, plateau(shapes))
    swap(hills, terrain(data, grid))
    legs.count = grid.feet.length
    grid.feet.forEach(({ x, z, size }, i) => {
      legs.setMatrixAt(
        i,
        new T.Matrix4().makeScale(size, APRON - FLOOR, size).setPosition(x, (APRON + FLOOR) / 2, z),
      )
      for (const dx of [-1, 1])
        for (const dz of [-1, 1])
          outline.push(new T.Vector3(x + (dx * size) / 2, FLOOR, z + (dz * size) / 2))
    })
    legs.instanceMatrix.needsUpdate = true
    legs.computeBoundingSphere()
    const { map, size } = baseShadow(w, d, rings, grid)
    swap(shadow, new T.PlaneGeometry(...size))
    shadow.position.set(-grid.cx, FLOOR, -grid.cz)
    shadow.material.map?.dispose()
    shadow.material.map = map
    shadow.material.needsUpdate = true
    return true
  }
  return { base, shadow, show, outline, ready: () => BASES !== undefined }
}
