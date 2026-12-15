// Builds src/data/country-bases.json: the outline and coarse relief of the country-shaped base
// under the radio, one entry per country in world-countries.json. Nothing is fetched at runtime.
// Sources, both public domain (downloads are cached in scripts/.cache):
//   outlines   Natural Earth 1:10m Admin-0, v5.1.2
//   elevation  NOAA ETOPO1, resampled to 3 arc-minutes
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const cache = join(root, 'scripts', '.cache')
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_'
const ETOPO =
  'https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.nc?altitude%5B(-90):3:(90)%5D%5B(-180):3:(180)%5D'

// Scene millimetres. The foot of the radio is 318 x 119.
const MAX_WIDTH = 460
const MAX_DEPTH = 300
const SLENDER_DEPTH = 400 // Chile and the like, which are too narrow to crowd the frame
const MIN_LAND = 2400 // mm²; sparser archipelagos fall back to their largest island
const MIN_PART = 16 // mm²
const DETAIL = 3 // mm²; smallest triangle a vertex may span
const CELL = 15
const UNITS = 2 // stored units per millimetre

// Distance, relative to the size of the group so far, at which a separate part still belongs.
const REACH = 0.3
const REACH_OF = { US: 0.1, NO: 0.1, JP: 0.1, IN: 0.15, DK: 0.45, MY: 0.7, CV: 0.7, KM: 0.8 }
// Natural Earth lists these apart from the ISO country that the picker offers.
const MERGE = { SOL: 'SO', CYN: 'CY', CNM: 'CY', ESB: 'CY', WSB: 'CY' }
// Keeps Crimea with Ukraine, as in ISO 3166. The default file follows de facto control.
const VIEW = { UA: 'countries_ukr', RU: 'countries_ukr' }

async function cached(name, url) {
  const path = join(cache, name)
  try {
    return await readFile(path)
  } catch {
    console.log('Fetching', name)
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url} responded ${response.status}`)
    const data = Buffer.from(await response.arrayBuffer())
    await writeFile(path, data)
    return data
  }
}

async function layer(name) {
  const { features } = JSON.parse(await cached(`ne_10m_${name}.geojson`, `${NE}${name}.geojson`))
  const byCode = new Map()
  for (const { properties, geometry } of features) {
    const code = MERGE[properties.ADM0_A3] ?? properties.ISO_A2_EH
    const parts = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
    byCode.set(code, [...(byCode.get(code) ?? []), ...parts])
  }
  return byCode
}

const ROWS = 3601
const COLS = 7201
async function elevation() {
  const nc = await cached('etopo1-3min.nc', ETOPO)
  // netCDF classic: the one data variable is last, padded to four bytes.
  const start = nc.length - Math.ceil((ROWS * COLS * 2) / 4) * 4
  return (lon, lat) => {
    const row = Math.round((lat + 90) * 20)
    const col = Math.round(((((lon + 180) % 360) + 360) % 360) * 20)
    return Math.max(0, nc.readInt16BE(start + 2 * (row * COLS + col)))
  }
}

const area = (ring) => {
  let sum = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  return sum / 2
}

/** Joins parts that share a border (or were cut at the antimeridian) by cancelling shared edges. */
function dissolve(parts) {
  const key = ([lon, lat]) => (lat < -89.99 ? '0,-90' : (lon === -180 ? 180 : lon) + ',' + lat)
  const at = new Map()
  const edges = new Map()
  for (const ring of parts.flat())
    for (let i = 1; i < ring.length; i++) {
      const a = key(ring[i - 1])
      const b = key(ring[i])
      at.set(a, ring[i - 1]).set(b, ring[i])
      if (a === b) continue
      if (edges.get(b)?.delete(a)) continue
      if (!edges.has(a)) edges.set(a, new Set())
      edges.get(a).add(b)
    }
  const rings = []
  for (const [start, next] of edges)
    while (next.size) {
      const ring = []
      let here = start
      do {
        ring.push(at.get(here))
        const [to] = edges.get(here)
        edges.get(here).delete(to)
        here = to
      } while (here !== start)
      rings.push(ring)
    }
  // GeoJSON from Natural Earth winds outer rings clockwise and holes the other way.
  const outer = rings.filter((ring) => area(ring) < 0).map((ring) => [ring])
  for (const hole of rings.filter((ring) => area(ring) > 0))
    outer.find(([ring]) => inside([ring], ...hole[0]))?.push(hole)
  return outer
}

function inside(rings, x, y) {
  let hit = false
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i]
      const [bx, by] = ring[j]
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit
    }
  return hit
}

/** Lambert azimuthal equal-area, in earth radii with north up: true proportions at any latitude. */
function projection(lon0, lat0) {
  const rad = Math.PI / 180
  const s0 = Math.sin(lat0 * rad)
  const c0 = Math.cos(lat0 * rad)
  return {
    to([lon, lat]) {
      const s = Math.sin(lat * rad)
      const c = Math.cos(lat * rad)
      const d = (lon - lon0) * rad
      const k = Math.sqrt(2 / Math.max(1e-9, 1 + s0 * s + c0 * c * Math.cos(d)))
      return [k * c * Math.sin(d), k * (c0 * s - s0 * c * Math.cos(d))]
    },
    from(x, y) {
      const r = Math.hypot(x, y) || 1e-12
      const c = 2 * Math.asin(Math.min(1, r / 2))
      const lat = Math.asin(Math.cos(c) * s0 + (y * Math.sin(c) * c0) / r)
      const lon = Math.atan2(x * Math.sin(c), r * c0 * Math.cos(c) - y * s0 * Math.sin(c))
      return [lon0 + lon / rad, lat / rad]
    },
  }
}

function bounds(points) {
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
  }
  return box
}

const gap = (a, b) =>
  Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]))

/** The largest part and every part near enough to it, directly or through other parts. */
function group(parts, reach) {
  const rest = parts.map((part) => ({ part, box: bounds(part[0]) }))
  const kept = [rest.shift()]
  for (;;) {
    const [x0, y0, x1, y1] = bounds(kept.flatMap(({ box }) => [box.slice(0, 2), box.slice(2)]))
    const limit = reach * Math.hypot(x1 - x0, y1 - y0)
    const i = rest.findIndex((r) => kept.some((k) => gap(k.box, r.box) <= limit))
    if (i < 0) return kept.map(({ part }) => part)
    kept.push(...rest.splice(i, 1))
  }
}

/** Scales parts into the available space, centred on the origin, with y pointing south. */
function fit(parts) {
  const [x0, y0, x1, y1] = bounds(parts.flatMap((part) => part[0]))
  const w = x1 - x0
  const d = y1 - y0
  const scale = Math.min(MAX_WIDTH / w, (w / d < 0.4 ? SLENDER_DEPTH : MAX_DEPTH) / d)
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  return {
    parts: parts.map((part) => part.map((ring) => ring.map(([x, y]) => [(x - cx) * scale, (cy - y) * scale]))),
    back: (x, z) => [x / scale + cx, cy - z / scale],
    scale,
  }
}

/** Visvalingam simplification, after dropping points too close together to matter. */
function simplify(ring) {
  const p = []
  for (const point of ring)
    if (!p.length || Math.hypot(point[0] - p.at(-1)[0], point[1] - p.at(-1)[1]) > 0.2) p.push(point)
  const size = (i) => Math.abs(area([p.at(i - 1), p[i], p[(i + 1) % p.length]]))
  const sizes = p.map((_, i) => size(i))
  while (p.length > 4) {
    let least = 0
    for (let i = 1; i < p.length; i++) if (sizes[i] < sizes[least]) least = i
    if (sizes[least] > DETAIL) break
    p.splice(least, 1)
    sizes.splice(least, 1)
    const before = (least - 1 + p.length) % p.length
    const after = least % p.length
    sizes[before] = size(before)
    sizes[after] = size(after)
  }
  return p
}

function relief(parts, w, d, scale, unproject, height) {
  const cols = Math.max(2, Math.round(w / CELL) + 1)
  const rows = Math.max(2, Math.round(d / CELL) + 1)
  const dx = w / (cols - 1)
  const dz = d / (rows - 1)
  const rings = parts.flat()
  const nodes = []
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = i * dx - w / 2
      const z = j * dz - d / 2
      nodes.push({ i, j, x, z, land: inside(rings, x, z), metres: 0 })
    }
  const land = nodes.filter((n) => n.land)
  const near = nodes.filter((n) => land.some((l) => Math.abs(l.i - n.i) < 3 && Math.abs(l.j - n.j) < 3))
  // Three-minute samples say nothing about a country this small: rise gently from the coast.
  const tiny = (Math.max(w, d) / scale) * 6371 < 40
  for (const n of near) {
    if (tiny) {
      if (n.land)
        n.metres = Math.min(45, ...rings.flat().map(([x, z]) => Math.hypot(x - n.x, z - n.z)))
      continue
    }
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const [lon, lat] = unproject(n.x + (a * dx) / 5, n.z + (b * dz) / 5)
        n.metres += height(lon, lat) / 25
      }
  }
  const low = land.reduce((m, n) => Math.min(m, n.metres), Infinity)
  const high = land.reduce((m, n) => Math.max(m, n.metres), low + 1)
  const level = (n) => Math.round(35 * Math.min(1, Math.max(0, (n.metres - low) / (high - low))))
  const wanted = new Set(near)
  return {
    c: cols,
    // Exaggerated and normalised per country, so a flat country is still flatter than Nepal.
    h: land.length ? Number((tiny ? 3 : 2 + 7 * Math.sqrt(Math.min(1, (high - low) / 5000))).toFixed(1)) : 0,
    e: land.length ? nodes.map((n) => (wanted.has(n) ? level(n).toString(36) : '0')).join('') : '',
  }
}

function encode(ring) {
  let px = 0
  let pz = 0
  return ring.flatMap(([x, z]) => {
    const qx = Math.round(x * UNITS)
    const qz = Math.round(z * UNITS)
    const step = [qx - px, qz - pz]
    px = qx
    pz = qz
    return step
  })
}

async function main() {
  await mkdir(cache, { recursive: true })
  const countries = JSON.parse(await readFile(join(root, 'src/data/world-countries.json'), 'utf8'))
  // Map units split off territories, such as Réunion, that the first file counts as France.
  const layers = { units: await layer('map_units') }
  for (const name of ['countries', ...new Set(Object.values(VIEW))]) layers[name] = await layer(name)
  const height = await elevation()
  const out = {}
  const missing = []
  for (const { code } of countries) {
    let parts = layers[VIEW[code] ?? 'countries'].get(code) ?? layers.units.get(code)
    if (!parts) {
      missing.push(code)
      continue
    }
    if (['SO', 'CY', 'KZ', 'RU', 'FJ', 'AQ'].includes(code)) parts = dissolve(parts)
    const main = parts.reduce((a, b) => (Math.abs(area(b[0])) > Math.abs(area(a[0])) ? b : a))
    // Centre on the main part, via a first projection from any of its points.
    let centre = main[0][0]
    for (let i = 0; i < 3; i++) {
      const p = projection(...centre)
      const [x0, y0, x1, y1] = bounds(main[0].map(p.to))
      centre = p.from((x0 + x1) / 2, (y0 + y1) / 2)
    }
    if (code === 'AQ') centre = [0, -90]
    const { to, from } = projection(...centre)
    const flat = parts
      .map((part) => part.map((ring) => ring.map(to)))
      .sort((a, b) => Math.abs(area(b[0])) - Math.abs(area(a[0])))
    const landOf = ({ parts }) => parts.reduce((sum, part) => sum + Math.abs(area(part[0])), 0)
    let fitted = fit(group(flat, REACH_OF[code] ?? REACH))
    if (landOf(fitted) < MIN_LAND) fitted = fit([flat[0]])
    const shapes = fitted.parts
      .filter((part, i) => i === 0 || Math.abs(area(part[0])) > MIN_PART)
      .map((part) => part.filter((ring, i) => i === 0 || Math.abs(area(ring)) > MIN_PART).map(simplify))
    const [x0, z0, x1, z1] = bounds(shapes.flatMap((part) => part[0]))
    const w = 2 * Math.max(-x0, x1)
    const d = 2 * Math.max(-z0, z1)
    const grid = relief(shapes, w, d, fitted.scale, (x, z) => from(...fitted.back(x, z)), height)
    out[code] = { w: Math.round(w), d: Math.round(d), ...grid, p: shapes.map((part) => part.map(encode)) }
  }
  if (missing.length) throw new Error('No outline for ' + missing.join(', '))
  const lines = Object.entries(out).map(([code, base]) => `"${code}":${JSON.stringify(base)}`)
  const path = join(root, 'src/data/country-bases.json')
  await writeFile(path, '{\n' + lines.join(',\n') + '\n}\n')
  console.log(`Saved ${lines.length} countries to ${path}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
