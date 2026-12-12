import { useEffect, useState } from 'react'
import { RoomCard } from '../components/RoomCard'
import { StayPanel } from '../components/StayPanel'
import { call, type BoardRoom, type User } from '../lib/api'
import { useNow } from '../lib/hooks'
import { STATUS_LABEL } from '../lib/status'

export function Board({ user }: { user: User }): React.JSX.Element {
  const [rooms, setRooms] = useState<BoardRoom[]>([])
  const [openId, setOpenId] = useState<number | null>(null)
  const now = useNow(30_000)
  const refresh = (): void => void call('board:get').then(setRooms, () => {})

  useEffect(refresh, [now])

  const counts = rooms.reduce<Record<string, number>>(
    (acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }),
    {}
  )
  const open = rooms.find((r) => r.roomId === openId)

  return (
    <section>
      <div className="page-head">
        <h1>Room board</h1>
        <ul className="legend">
          {(Object.keys(STATUS_LABEL) as BoardRoom['status'][]).map((s) => (
            <li key={s}>
              <span className={`dot dot-${s}`} /> {STATUS_LABEL[s]} <b>{counts[s] ?? 0}</b>
            </li>
          ))}
        </ul>
      </div>
      <div className="room-grid">
        {rooms.map((r) => (
          <RoomCard key={r.roomId} room={r} onOpen={() => setOpenId(r.roomId)} />
        ))}
      </div>
      {open && (
        <StayPanel room={open} user={user} onClose={() => setOpenId(null)} onChanged={refresh} />
      )}
    </section>
  )
}
