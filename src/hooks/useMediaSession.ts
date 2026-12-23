import * as React from 'react'
import type { Radio } from './useRadio'

const ICON_SIZES = [192, 512]

/** Lock screen, headset and keyboard media keys. */
export function useMediaSession(radio: Radio, now: { title: string; artist: string }): void {
  const latest = React.useRef(radio)
  React.useEffect(() => {
    latest.current = radio
  })

  React.useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    const on = () => {
      if (!latest.current.power) latest.current.togglePower()
    }
    const off = () => {
      if (latest.current.power) latest.current.togglePower()
    }
    const handlers: [MediaSessionAction, () => void][] = [
      ['play', on],
      ['pause', off],
      ['stop', off],
      ['nexttrack', () => (latest.current.nextStation(), on())],
      ['previoustrack', () => (latest.current.prevStation(), on())],
    ]
    const set = (action: MediaSessionAction, handler: (() => void) | null) => {
      try {
        session.setActionHandler(action, handler)
      } catch {
        // this browser does not know the action
      }
    }
    for (const [action, handler] of handlers) set(action, handler)
    return () => {
      for (const [action] of handlers) set(action, null)
      session.metadata = null
      session.playbackState = 'none'
    }
  }, [])

  React.useEffect(() => {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: now.title,
      artist: now.artist,
      album: 'Vintage Radio',
      artwork: ICON_SIZES.map((n) => ({
        src: new URL(`icons/icon-${n}.png`, document.baseURI).href,
        sizes: `${n}x${n}`,
        type: 'image/png',
      })),
    })
  }, [now.title, now.artist])

  React.useEffect(() => {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = radio.power ? 'playing' : 'paused'
  }, [radio.power])
}
