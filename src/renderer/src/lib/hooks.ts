import { useCallback, useEffect, useState } from 'react'
import { toast } from './api'

/** Loads data once (and whenever `reload` is called or deps change). */
export function useLoad<T>(
  load: () => Promise<T>,
  deps: unknown[] = []
): [T | undefined, () => void] {
  const [data, setData] = useState<T>()
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    load().then(
      (d) => live && setData(d),
      () => {}
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps])
  return [data, useCallback(() => setTick((t) => t + 1), [])]
}

/** Wraps an async action so its button can be disabled while it runs; any error is shown as a toast once. */
export function useBusy(): [boolean, (fn: () => Promise<unknown>) => Promise<void>] {
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      if (!(e as { shown?: boolean }).shown) toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }, [])
  return [busy, run]
}

export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
