import { BAND_RANGE, type Band } from '../types'

export function formatFreq(band: Band, freq: number) {
  return `${band === 'FM' ? freq.toFixed(1) : Math.round(freq)} ${BAND_RANGE[band].unit}`
}
