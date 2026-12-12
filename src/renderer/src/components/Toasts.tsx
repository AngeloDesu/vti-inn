import { useEffect, useState } from 'react'

type T = { id: number; message: string; kind: 'error' | 'ok' }

export function Toasts(): React.JSX.Element {
  const [items, setItems] = useState<T[]>([])
  useEffect(() => {
    let n = 0
    const on = (e: Event): void => {
      const { message, kind } = (e as CustomEvent).detail
      const id = ++n
      setItems((xs) => [...xs, { id, message, kind }])
      setTimeout(
        () => setItems((xs) => xs.filter((x) => x.id !== id)),
        kind === 'error' ? 6000 : 3000
      )
    }
    window.addEventListener('toast', on)
    return () => window.removeEventListener('toast', on)
  }, [])
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          {t.message}
        </div>
      ))}
    </div>
  )
}
