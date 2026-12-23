import { expect, it } from 'vitest'
import { SLEEP_FADE_MS, sleepGain } from './sleep'

it('is full until the fade, then falls to silence', () => {
  expect(sleepGain(60 * 60_000)).toBe(1)
  expect(sleepGain(SLEEP_FADE_MS)).toBe(1)
  expect(sleepGain(SLEEP_FADE_MS / 2)).toBe(0.5)
  expect(sleepGain(0)).toBe(0)
  expect(sleepGain(-5000)).toBe(0)
})
