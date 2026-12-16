import React, { useEffect, useState } from 'react'

/** Minutes agents sat waiting on the operator since midnight; null until the main process answers. */
function useWaitedOnYouToday(now: number): number | null {
  const [minutes, setMinutes] = useState<number | null>(null)
  useEffect(() => {
    const midnight = new Date(now).setHours(0, 0, 0, 0)
    void window.electronAPI?.attention
      ?.measures({ window: { from: midnight, to: now } })
      .then((result) => setMinutes(result.data.waitedOnYouToday))
      .catch(() => setMinutes(null))
  }, [now])
  return minutes
}

/** "Agents waited on you N min today", or nothing until it is known and above zero. */
export function WaitedOnYou(props: { now: number; className: string }): React.JSX.Element | null {
  const minutes = useWaitedOnYouToday(props.now)
  if (minutes === null || Math.round(minutes) === 0) return null
  return (
    <span className={props.className}>
      Agents waited on you <b>{Math.round(minutes)} min</b> today
    </span>
  )
}
