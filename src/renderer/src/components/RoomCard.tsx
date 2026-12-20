import type { BoardRoom } from '../lib/api'
import { fmtLeft } from '../lib/format'
import { roomLook } from '../lib/status'

// the notice only covers the next 24 hours, so a weekday is enough to tell today from tomorrow
const soon = new Intl.DateTimeFormat('en-PH', {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit'
})

export function RoomCard({
  room,
  selected,
  onOpen
}: {
  room: BoardRoom
  selected?: boolean
  onOpen: () => void
}): React.JSX.Element {
  // msLeft is measured by the main process when the board was fetched (every 30s and after each action).
  const left = room.msLeft !== undefined ? fmtLeft(room.msLeft) : null
  const { look, label } = roomLook(room)
  const s = room.stay
  const used =
    s && room.msLeft !== undefined && s.endAt > s.startAt
      ? Math.min(100, Math.max(0, 100 - (room.msLeft / (s.endAt - s.startAt)) * 100))
      : null
  return (
    <button
      className={`room${selected ? ' room-selected' : ''}`}
      onClick={onOpen}
      aria-pressed={selected}
    >
      <span className="room-top">
        <span className="room-number">{room.number}</span>
        <span className={`chip chip-${look}`}>{label}</span>
      </span>
      <span className="room-type">{room.typeName}</span>
      {s && <span className="room-guest">{s.guestName}</span>}
      {left && <span className="room-left">{left}</span>}
      {used !== null && (
        <span className="room-bar">
          <span className={`fill-${look}`} style={{ width: `${used}%` }} />
        </span>
      )}
      {room.nextBooking && (
        <span className="room-notice">
          ⚠ Reserved
          <span className="room-notice-line">{soon.format(room.nextBooking.startAt)}</span>
          <span className="room-notice-name">{room.nextBooking.guestName}</span>
        </span>
      )}
    </button>
  )
}
