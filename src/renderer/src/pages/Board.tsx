import { useEffect, useState } from 'react'
import { RoomCard } from '../components/RoomCard'
import { StayForm } from '../components/StayForm'
import { StayPanel } from '../components/StayPanel'
import { call, type BoardRoom, type User } from '../lib/api'
import { useNow } from '../lib/hooks'
import { STATUS_LABEL } from '../lib/status'

export function Board({ user }: { user: User }): React.JSX.Element {
  const [rooms, setRooms] = useState<BoardRoom[]>([])
  const [openId, setOpenId] = useState<number | null>(null)
  const [find, setFind] = useState('')
  const [form, setForm] = useState<'walkin' | 'book' | null>(null)
  const now = useNow(30_000)
  const refresh = (): void => void call('board:get').then(setRooms, () => {})

  useEffect(refresh, [now])

  const counts = rooms.reduce<Record<string, number>>(
    (acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }),
    {}
  )
  const q = find.trim().toLowerCase()
  const shown = q
    ? rooms.filter((r) =>
        [r.number, r.stay?.guestName, r.nextBooking?.guestName].some((t) =>
          t?.toLowerCase().includes(q)
        )
      )
    : rooms
  const open = rooms.find((r) => r.roomId === openId)

  return (
    <section className="board">
      <div className="board-main">
        <div className="page-head">
          <h1>Room board</h1>
          <div className="board-tools">
            <input
              type="search"
              aria-label="Find a guest or room"
              placeholder="Find a guest or room"
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
            <button className="btn" onClick={() => setForm('book')}>
              + Booking
            </button>
            <button className="btn btn-primary" onClick={() => setForm('walkin')}>
              + Walk-in
            </button>
          </div>
        </div>
        <ul className="legend">
          {(Object.keys(STATUS_LABEL) as BoardRoom['status'][]).map((s) => (
            <li key={s} className={`chip chip-${s}`}>
              {STATUS_LABEL[s]} <b>{counts[s] ?? 0}</b>
            </li>
          ))}
        </ul>
        <div className="room-grid">
          {shown.map((r) => (
            <RoomCard
              key={r.roomId}
              room={r}
              selected={r.roomId === openId}
              onOpen={() => setOpenId(r.roomId)}
            />
          ))}
        </div>
        {q && !shown.length && <p className="muted">No room or guest matches “{find.trim()}”.</p>}
      </div>
      {open ? (
        <StayPanel
          key={open.roomId}
          docked
          room={open}
          user={user}
          onClose={() => setOpenId(null)}
          onChanged={refresh}
        />
      ) : (
        <aside className="side-panel side-panel-empty">
          <p className="muted">Tap a room to see its guest, bill and actions here.</p>
        </aside>
      )}
      {form && (
        <StayForm
          mode={form}
          onCancel={() => setForm(null)}
          onDone={(s) => {
            setForm(null)
            refresh()
            setOpenId(s.room_id)
          }}
        />
      )}
    </section>
  )
}
