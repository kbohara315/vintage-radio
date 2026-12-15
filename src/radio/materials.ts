import { CanvasTexture, SRGBColorSpace } from 'three'
import { BAND_RANGE, type Band } from '../types'

export function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}

export function walnut() {
  return paint(1024, 512, (c) => {
    c.fillStyle = '#924825'
    c.fillRect(0, 0, 1024, 512)
    for (let i = 0; i < 4000; i++) {
      const y = Math.random() * 560 - 24
      c.strokeStyle = Math.random() < 0.52 ? '#35130625' : '#ffbb7120'
      c.lineWidth = Math.random() ** 4 * 3 + 0.3
      c.beginPath()
      for (let x = 0; x <= 1024; x += 8) {
        c.lineTo(
          x,
          y + 6 * Math.sin(x * 0.009 + y * 0.035) + 2 * Math.sin(x * 0.018 + y * 0.09) + Math.random(),
        )
      }
      c.stroke()
    }
  })
}

export function scale(active: Band) {
  return paint(1200, 360, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 360)
    ;['#0a191a', '#285354', '#132c31', '#081a20'].forEach((s, i) => g.addColorStop(i / 3, s))
    c.fillStyle = g
    c.fillRect(0, 0, 1200, 360)
    c.textAlign = 'center'
    for (const band of ['FM', 'AM'] as const) {
      const fm = band === 'FM'
      const { min, max, unit } = BAND_RANGE[band]
      const x = (v: number) => 150 + (950 * (v - min)) / (max - min)
      c.fillStyle = active === band ? '#fff2bb' : '#94b9ae'
      c.font = 'bold 48px sans-serif'
      const y = fm ? 90 : 307
      c.fillText(band, 66, y)
      c.font = 'bold 41px sans-serif'
      for (const n of fm ? [88, 92, 96, 100, 104, 108] : [530, 700, 900, 1100, 1300, 1600])
        c.fillText(String(n), x(n), y)
      c.font = '26px sans-serif'
      c.fillText(unit, 65, fm ? 130 : 257)
      for (let i = 0; i <= (fm ? 100 : 107); i++) {
        const len = i % 5 === 0 ? 54 : 26
        c.fillRect(x(min + i * (fm ? 0.2 : 10)), fm ? 170 : 190, i % 5 === 0 ? 5 : 3, fm ? -len : len)
      }
    }
    c.fillStyle = '#ffe0a5'
    c.fillRect(145, 178, 962, 3)
  })
}

export function face() {
  return paint(1200, 1080, (c) => {
    c.fillStyle = '#262321'
    c.fillRect(0, 0, 1200, 1080)
    c.textAlign = 'center'
    c.fillStyle = '#ffdfaa'
    c.font = 'bold 52px sans-serif'
    c.fillText('P E N S O N I C', 600, 106)
    c.font = 'bold 38px sans-serif'
    for (const [x, label] of [
      [226, 'VOLUME'],
      [974, 'TUNING'],
    ] as const) {
      c.fillText(label, x, 1015)
      for (let i = -12; i <= 12; i++) {
        c.save()
        c.translate(x, 778)
        c.rotate((i * Math.PI) / 16)
        c.fillRect(-2, -201, 4, i % 4 ? 12 : 26)
        c.restore()
      }
    }
    c.fillText('AM     FM', 600, 703)
    c.font = 'italic 50px Georgia,serif'
    c.fillText('Night Owl', 600, 975)
  })
}

export function weave() {
  return paint(1024, 1024, (c) => {
    c.fillStyle = '#20150e'
    c.fillRect(0, 0, 1024, 1024)
    for (let x = 0; x < 1024; x += 12) {
      c.fillStyle = '#865831'
      c.fillRect(x, 0, 5, 1024)
      for (let y = 0; y < 1024; y += 16) {
        const top = y + (x % 24 ? 8 : 0)
        c.fillStyle = '#ba8e5b'
        c.fillRect(x - 4, top, 14, 6)
        c.fillStyle = '#f9d8a2'
        c.fillRect(x - 3, top, 11, 2)
      }
    }
    const g = c.createRadialGradient(512, 512, 240, 512, 512, 500)
    g.addColorStop(0, '#0006')
    g.addColorStop(0.8, '#0009')
    g.addColorStop(1, '#0000')
    c.fillStyle = g
    c.fillRect(0, 0, 1024, 1024)
  })
}
