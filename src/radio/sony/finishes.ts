import * as T from 'three'

type Context = CanvasRenderingContext2D

// Repeatable grain and fibres, including across React development remounts.
function randomSource(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function texture(w: number, h: number, draw: (ctx: Context) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// Coordinates for printed parts are in millimetres, measured from their centres.
function print(w: number, h: number, scale: number, draw: (ctx: Context) => void) {
  return texture(w * scale, h * scale, (c) => {
    c.scale(scale, scale)
    c.translate(w / 2, h / 2)
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    draw(c)
  })
}

export function walnut() {
  const rng = randomSource(9740)
  const map = texture(1536, 768, (c) => {
    const pixels = c.createImageData(1536, 768)
    const noise = Float32Array.from({ length: 4096 }, () => rng() - 0.5)
    function sample(v: number) {
      const n = Math.floor(v)
      return T.MathUtils.lerp(noise[n & 4095], noise[(n + 1) & 4095], v - n)
    }
    for (let y = 0; y < 768; y++)
      for (let x = 0; x < 1536; x++) {
        const i = (y * 1536 + x) * 4
        const p =
          y +
          8 * sample(x / 300 + y / 210) +
          4 * sample(x / 120 - y / 320) +
          1.8 * sample(x / 90 + y / 60)
        const fine = sample(p * 0.86 + x * 0.004)
        const pores = Math.max(0, sample(2 * p + x * 0.026) - 0.27) * sample(x * 0.09 + y) * 320
        const tone =
          sample(p / 74) * 47 +
          sample(p / 18 + x / 800) * 36 +
          sample(p / 4) * 21 +
          fine * 26 +
          pores +
          (rng() - 0.5) * 15
        pixels.data[i] = 119 + tone
        pixels.data[i + 1] = 74 + tone * 0.82
        pixels.data[i + 2] = 46 + tone * 0.68
        pixels.data[i + 3] = 255
      }
    c.putImageData(pixels, 0, 0)
  })
  map.wrapS = map.wrapT = T.RepeatWrapping
  return map
}

export function linen() {
  const rng = randomSource(44)
  const map = texture(512, 512, (c) => {
    c.fillStyle = '#1f1816'
    c.fillRect(0, 0, 512, 512)
    for (let y = -1; y < 33; y++)
      for (let x = -1; x < 33; x++) {
        c.save()
        c.translate(x * 16 + 8, y * 16 + 8)
        c.rotate((((x + y) % 2) * Math.PI) / 2 + 0.13)
        const g = c.createLinearGradient(-7, 0, 7, 0)
        g.addColorStop(0, '#302522')
        g.addColorStop(0.3, '#a28b75')
        g.addColorStop(0.55, '#756050')
        g.addColorStop(1, '#241a19')
        c.globalAlpha = 0.65 + rng() * 0.35
        c.fillStyle = g
        c.beginPath()
        c.ellipse(0, 0, 7.5, 11, 0, 0, Math.PI * 2)
        c.fill()
        for (let j = 0; j < 9; j++) {
          c.fillStyle = rng() > 0.5 ? '#f9eace40' : '#160d0a60'
          c.fillRect(rng() * 12 - 6, -8 + rng() * 5, 0.8, rng() * 14)
        }
        c.restore()
      }
  })
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(7.8, 7.1)
  return map
}

export function speakerShade() {
  return print(194, 174, 4, (c) => {
    const g = c.createRadialGradient(0, 2, 8, 0, 2, 84)
    g.addColorStop(0, '#0d09070d')
    g.addColorStop(0.78, '#0d090712')
    g.addColorStop(0.88, '#0d09071e')
    g.addColorStop(1, '#0d090700')
    c.fillStyle = g
    c.fillRect(-97, -87, 194, 174)
    for (let i = 0; i < 4; i++) {
      const d = i % 2 ? 97 : 87
      const shade = c.createLinearGradient(0, -d, 0, 10 - d)
      shade.addColorStop(0, i === 0 ? '#10090099' : '#1009005c')
      shade.addColorStop(1, '#10090000')
      c.fillStyle = shade
      c.fillRect(-100, -d, 200, 10)
      c.rotate(Math.PI / 2)
    }
  })
}

export function badge() {
  return print(43, 10, 16, (c) => {
    c.scale(1.27, 1)
    c.font = 'bold 10.5px "Times New Roman", serif'
    c.strokeStyle = '#fff'
    c.lineWidth = 0.22
    c.fillStyle = '#fff'
    c.strokeText('SONY', 0, 0.6, 32)
    c.fillText('SONY', 0, 0.6, 32)
  })
}

function brushed(c: Context, w: number, h: number) {
  const random = randomSource(311)
  const base = c.createLinearGradient(-w / 2, 0, w / 2, 0)
  base.addColorStop(0, '#bbb7af')
  base.addColorStop(0.45, '#e3dfd6')
  base.addColorStop(1, '#cbc8c1')
  c.fillStyle = base
  c.fillRect(-w / 2, -h / 2, w, h)
  for (let i = 0; i < h * 22; i++) {
    c.fillStyle = random() > 0.5 ? '#ffffff23' : '#675e5119'
    c.fillRect(-w + random() * w * 1.5, random() * h - h / 2, random() * w, 0.07)
  }
}

export function fascia() {
  return print(100, 176, 10, (c) => {
    brushed(c, 100, 176)
    c.fillStyle = '#231f1c'
    const label = (s: string, x: number, y: number, size = 3.3) => {
      c.font = '500 ' + size + 'px Arial, sans-serif'
      c.fillText(s, x, y)
    }

    label('T U N I N G', 21, -79, 3.4)
    label('BAND SELECT', 21, -31)
    label('FM    |    AM', 21, -27.4, 3)
    label('LOUDNESS', 21, -10.4)
    label('OFF   |   ON', 21, -6.8, 3)
    label('TONE', 21, 10.7)
    label('POWER / VOL', 21, 48)
    for (const y of [30, 68]) {
      for (let i = -5; i <= 5; i++) {
        const a = i * Math.PI * 0.145
        c.save()
        c.translate(21, y)
        c.rotate(a)
        c.fillRect(-0.17, -15, 0.34, 2.1)
        c.restore()
        if (y === 68) label(String(i + 5), 21 + Math.sin(a) * 17, y - Math.cos(a) * 17, 2.65)
      }
    }
    label('LOW', 5, 41, 2.7)
    label('HIGH', 37, 41, 2.7)
    label('OFF', 4, 81, 2.9)
    label('MAX', 38, 81, 2.9)
  })
}

export function bandNames() {
  return print(38, 18, 10, (c) => {
    brushed(c, 38, 18)
    c.fillStyle = '#231f1c'
    c.font = '5.5px Arial, sans-serif'
    c.fillText('FM  AM', 0, 1)
  })
}

export function dial() {
  return print(35, 145, 12, (c) => {
    const g = c.createLinearGradient(-17.5, 0, 17.5, 0)
    g.addColorStop(0, '#161414')
    g.addColorStop(0.35, '#302b23')
    g.addColorStop(0.4, '#191613')
    g.addColorStop(1, '#0b0b0b')
    c.fillStyle = g
    c.fillRect(-18, -73, 36, 146)
    c.font = '4px Arial, sans-serif'
    const fm = (v: number) => 51 - (v - 88) * 5.15
    const am = (v: number) => 51 - (v - 530) * 0.096
    c.fillStyle = '#ecae6c'
    for (let n = 88; n <= 108; n += 2) c.fillText(String(n), -11.8, fm(n))
    for (let i = 0; i <= 100; i++) c.fillRect(-4.2, fm(88 + i / 5), i % 5 === 0 ? -2.7 : -1.35, 0.24)
    c.fillRect(-4.35, -56, 0.4, 112)
    c.fillText('MHz', -11.4, 62)
    c.fillStyle = '#fcf5dd'
    for (const v of [530, 600, 700, 800, 900, 1000, 1200, 1400, 1600]) c.fillText(String(v), 3, am(v))
    for (let n = 530; n <= 1600; n += 10)
      c.fillRect(10, am(n), n % 100 === 0 ? 4 : n % 50 === 0 ? 2.6 : 1.2, 0.22)
    c.fillText('kHz', 3, 62)
  })
}

export function machinedCap() {
  return texture(512, 512, (c) => {
    const g = c.createConicGradient(0.45, 256, 256)
    const stops = ['#bcb7ac', '#fdfcf7', '#88847c', '#c0bab1', '#78746d', '#eae7dd', '#bcb7ac']
    stops.forEach((v, i) => g.addColorStop(i / (stops.length - 1), v))
    c.fillStyle = g
    c.fillRect(0, 0, 512, 512)
    for (let r = 1; r < 256; r += 2) {
      c.strokeStyle = '#3e383220'
      c.lineWidth = 0.75
      c.beginPath()
      c.arc(256, 256, r, 0, Math.PI * 2)
      c.stroke()
    }
  })
}

export function rearBoard() {
  return print(308, 189, 5, (c) => {
    const rng = randomSource(974)
    c.fillStyle = '#986342'
    c.fillRect(-154, -94.5, 308, 189)
    for (let i = 0; i < 160000; i++) {
      c.fillStyle = rng() > 0.5 ? '#ffdca63d' : '#2e140d42'
      c.fillRect(308 * rng() - 154, 189 * rng() - 94.5, rng() * 0.8, 0.16 + rng() * 0.26)
    }
    c.fillStyle = c.strokeStyle = '#f6ebd7'
    c.textAlign = 'left'
    c.font = 'bold 6px Georgia,serif'
    c.fillText('SONY', -50, 47)
    c.font = 'bold 2.6px Arial'
    c.fillText('MODEL NO.  ICF-9740W', -28, 47)
    ;[
      'FM / AM  2 BANDS',
      'AC  120V   60Hz   10W',
      'MADE IN TAIWAN   REPUBLIC OF CHINA',
      'CERTIFICATION      COMPLYING WITH F.C.C.',
      'RULES PART 15',
    ].forEach((s, i) => c.fillText(s, -50, 51 + i * 3.2))
    c.fillStyle = '#d4c9b2'
    c.fillRect(-50, 68, 25, 7)
    c.fillStyle = '#27201e'
    c.font = '4px monospace'
    c.fillText(' 0 8 5 2 7 1', -50, 71.7, 23)
    c.fillStyle = '#f6ebd7'
    c.textAlign = 'center'
    c.lineWidth = 0.4
    c.strokeRect(18, 46, 82, 15)
    c.strokeRect(31, 69, 56, 12)
    c.font = 'bold 5px Arial'
    c.fillText('CAUTION', 59, 49.5)
    c.font = '3px Arial'
    c.fillText('RISK OF ELECTRIC SHOCK', 59, 54)
    c.fillText('DO NOT OPEN', 59, 58)
    for (const x of [26, 92]) {
      c.beginPath()
      c.moveTo(x - 7, 60)
      c.lineTo(x, 47)
      c.lineTo(x + 7, 60)
      c.closePath()
      c.stroke()
      c.font = 'bold 8px Arial'
      c.fillText('!', x, 55.5)
    }
    c.font = 'bold 4px Arial'
    c.fillText('ATTENTION', 59, 72)
    c.font = '2.8px Arial'
    c.fillText('RISQUE DE CHOC ÉLECTRIQUE', 59, 75.5)
    c.fillText('NE PAS OUVRIR', 59, 79)
    c.font = 'bold 3px Arial'
    c.fillText('FM EXT ANT', -74, 84)
    c.fillText('⏚       Y', -74, 89)
  })
}

export function contactShadow() {
  return texture(768, 384, (c) => {
    c.filter = 'blur(25px)'
    c.fillStyle = '#22181155'
    c.fillRect(107, 76, 570, 245)
    c.filter = 'blur(7px)'
    c.fillStyle = '#1c140ed9'
    c.fillRect(116, 89, 536, 206)
  })
}

// Bake the soft pool under the slab and the tighter shadows of the support blocks together.
export function baseShadow(
  w: number,
  d: number,
  rings: T.Vector2[][],
  { cx, cz, feet }: { cx: number; cz: number; feet: { x: number; z: number; size: number }[] },
) {
  const size: [number, number] = [w + 360, d + 360]
  const map = texture(Math.ceil(size[0] / 2), Math.ceil(size[1] / 2), (c) => {
    c.scale(0.5, 0.5)
    c.translate(size[0] / 2 + cx, size[1] / 2 + cz)
    c.beginPath()
    for (const ring of rings) {
      c.moveTo(ring[0].x + 26, -ring[0].y - 20)
      for (const { x, y } of ring) c.lineTo(x + 26, -y - 20)
      c.closePath()
    }
    c.filter = 'blur(24px)'
    c.fillStyle = '#47240e80'
    c.fill('evenodd')
    c.beginPath()
    for (const { x, z, size } of feet)
      c.roundRect(x - size / 2, z - size / 2, size, size, size * 0.13)
    c.filter = 'blur(10px)'
    c.fillStyle = '#321908ab'
    c.fill()
    c.filter = 'blur(2px)'
    c.fillStyle = '#281106da'
    c.fill()
  })
  return { map, size }
}

export function lampPool() {
  return texture(256, 256, (c) => {
    const light = c.createRadialGradient(128, 128, 0, 128, 128, 128)
    light.addColorStop(0, '#ff9b42')
    light.addColorStop(0.35, '#ff8a3080')
    light.addColorStop(1, '#ff7a2000')
    c.fillStyle = light
    c.fillRect(0, 0, 256, 256)
  })
}
