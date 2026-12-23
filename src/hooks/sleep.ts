/** How long the radio takes to fade before the sleep timer turns it off. */
export const SLEEP_FADE_MS = 20_000

/** Share of the volume knob left with `msLeft` to go. */
export function sleepGain(msLeft: number): number {
  return Math.min(1, Math.max(0, msLeft / SLEEP_FADE_MS))
}
