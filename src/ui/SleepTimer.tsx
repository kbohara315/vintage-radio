import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons'

interface Props {
  power: boolean
  sleepAt: number | null
  setSleep: (minutes: number | null) => void
}

/** The device's own picker over a button: the easiest thing to use half asleep. */
export function SleepTimer({ power, sleepAt, setSleep }: Props) {
  const [now, setNow] = useState(Date.now)
  const pressed = useRef(false)
  useEffect(() => {
    if (sleepAt === null) return
    const update = () => setNow(Date.now())
    update()
    const timer = setInterval(update, 5000)
    return () => clearInterval(timer)
  }, [sleepAt])
  const left = sleepAt === null ? 0 : Math.max(1, Math.ceil((sleepAt - now) / 60_000))
  return (
    <div className="sleep" data-on={left > 0} title={power ? 'Sleep timer' : 'Sleep timer: turn the radio on first'} data-off={!power}>
      <Icon name="timer" />
      {left > 0 && <span aria-hidden="true">{left}m</span>}
      <select
        aria-label={left ? `Sleep timer, ${left} minutes left` : 'Sleep timer'}
        value={left ? 'on' : ''}
        disabled={!power}
        onPointerDown={() => {
          pressed.current = true
        }}
        onKeyDown={() => {
          pressed.current = false
        }}
        onChange={(e) => {
          setSleep(Number(e.target.value) || null)
          // Hand the arrow keys back to the radio, or the next one would change the timer.
          if (pressed.current) e.target.blur()
        }}
      >
        <option value="">{left ? 'Turn timer off' : 'Sleep timer off'}</option>
        {left > 0 && (
          <option value="on" disabled>
            {left} min left
          </option>
        )}
        {[15, 30, 45, 60, 90].map((minutes) => (
          <option key={minutes} value={minutes}>
            Turn off in {minutes} min
          </option>
        ))}
      </select>
    </div>
  )
}
