import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { call, type BoardRoom, type User } from '../lib/api'
import { endAlerts, ring, WARN_MS } from '../lib/alerts'
import { fmtLeft, fmtTime } from '../lib/format'
import { useNow } from '../lib/hooks'
import { StayPanel } from './StayPanel'

const RING_EVERY_MS = 30_000

/**
 * Watches checked-in stays on every page: chimes 15 min before a stay ends, rings every 30 s once
 * it is past its end until staff click OK, and shows the room monitor panel when asked.
 */
export function EndWatch({
  user,
  monitorOpen,
  onCloseMonitor,
  onCounts,
  banner
}: {
  user: User
  monitorOpen: boolean
  onCloseMonitor: () => void
  /** Feeds the menu badge: occupied rooms and alerts still showing. */
  onCounts: (c: { occupied: number; alerts: number }) => void
  /** Another reminder (the remittance) shown in the same alert strip. */
  banner?: React.ReactNode
}): React.JSX.Element {
  const now = useNow(5_000)
  const [rooms, setRooms] = useState<BoardRoom[]>([])
  const [acked, setAcked] = useState<ReadonlySet<string>>(new Set())
  const [openId, setOpenId] = useState<number | null>(null)
  const seen = useRef(new Set<string>())
  const lastRing = useRef(0)

  const refresh = useCallback((): void => void call('board:get').then(setRooms, () => {}), [])
  useEffect(refresh, [now, refresh])

  const alerts = useMemo(() => endAlerts(rooms, now, acked), [rooms, now, acked])

  useEffect(() => {
    const fresh = alerts.filter((a) => !seen.current.has(a.key))
    fresh.forEach((a) => seen.current.add(a.key))
    const t = Date.now()
    if (alerts.some((a) => a.level === 'over') && t - lastRing.current >= RING_EVERY_MS) {
      lastRing.current = t
      ring('over')
    } else if (fresh.some((a) => a.level === 'soon')) ring('soon')
    if (fresh.length && !document.hasFocus()) {
      for (const a of fresh) new Notification(message(a, t)).onclick = () => focus()
      void call('app:attention').catch(() => {})
    }
  }, [alerts])

  const occupied = rooms
    .filter((r) => (r.status === 'occupied' || r.status === 'overdue') && r.stay)
    .sort((a, b) => a.stay!.endAt - b.stay!.endAt)
  const open = rooms.find((r) => r.roomId === openId)
  useEffect(
    () => onCounts({ occupied: occupied.length, alerts: alerts.length }),
    [onCounts, occupied.length, alerts.length]
  )

  return (
    <>
      {(alerts.length > 0 || banner) && (
        <div className="end-alerts" role="alert">
          {banner}
          {alerts.map((a) => (
            <div key={a.key} className={`end-alert end-alert-${a.level}`}>
              <span>{message(a, now)}</span>
              <button className="btn btn-sm" onClick={() => setOpenId(a.room.roomId)}>
                Open
              </button>
              <button className="btn btn-sm" onClick={() => setAcked((s) => new Set(s).add(a.key))}>
                OK
              </button>
            </div>
          ))}
        </div>
      )}
      {monitorOpen && (
        <aside className="monitor" aria-label="Room monitor">
          <div className="monitor-head">
            <h2>Room monitor</h2>
            <button className="btn btn-sm btn-ghost" onClick={onCloseMonitor}>
              Close
            </button>
          </div>
          {occupied.length === 0 ? (
            <p className="muted">No occupied rooms.</p>
          ) : (
            <table className="monitor-table">
              <thead>
                <tr>
                  <th>Room</th>
                  <th>Guest</th>
                  <th>Started</th>
                  <th>Ends</th>
                  <th>Left</th>
                </tr>
              </thead>
              <tbody>
                {occupied.map((r) => {
                  const left = r.stay!.endAt - now
                  const tone = left <= 0 ? 'over' : left <= WARN_MS ? 'soon' : ''
                  return (
                    <tr
                      key={r.roomId}
                      className={tone && `monitor-${tone}`}
                      onClick={() => setOpenId(r.roomId)}
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && setOpenId(r.roomId)}
                    >
                      <td>
                        <b>{r.number}</b>
                      </td>
                      <td>{r.stay!.guestName}</td>
                      <td>{fmtTime(r.stay!.startAt)}</td>
                      <td>{fmtTime(r.stay!.endAt)}</td>
                      <td>{fmtLeft(left)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </aside>
      )}
      {open && (
        <StayPanel room={open} user={user} onClose={() => setOpenId(null)} onChanged={refresh} />
      )}
    </>
  )
}

function message(a: { level: 'soon' | 'over'; room: BoardRoom }, now: number): string {
  const who = `Room ${a.room.number} (${a.room.stay!.guestName})`
  return a.level === 'soon'
    ? `${who} ends in ${fmtLeft(a.room.stay!.endAt - now).replace(' left', '')}`
    : `${who} — time's up`
}
