import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

const KEY = 'vintage-radio:night'
const system = matchMedia('(prefers-color-scheme: dark)')
const follow = (changed: () => void) => {
  system.addEventListener('change', changed)
  return () => system.removeEventListener('change', changed)
}

function load(): boolean | null {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === 'on' ? true : saved === 'off' ? false : null
  } catch {
    return null
  }
}

/** Night follows the device until the listener picks a side; picking the device's side follows it again. */
export function useNight() {
  const dark = useSyncExternalStore(follow, () => system.matches)
  const [chosen, setChosen] = useState(load)
  const night = chosen ?? dark
  useLayoutEffect(() => {
    document.documentElement.dataset.night = String(night)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', night ? '#120e0c' : '#eeeae4')
  }, [night])
  function toggle() {
    const next = night === dark ? !night : null
    setChosen(next)
    try {
      if (next === null) localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, next ? 'on' : 'off')
    } catch {
      // The choice still holds until the page closes.
    }
  }
  return [night, toggle] as const
}
