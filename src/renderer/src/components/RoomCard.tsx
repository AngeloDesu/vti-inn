import type { BoardRoom } from '../lib/api'
import { fmtLeft } from '../lib/format'
import { STATUS_LABEL } from '../lib/status'

// the notice only covers the next 24 hours, so a weekday is enough to tell today from tomorrow
const soon = new Intl.DateTimeFormat('en-PH', {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit'
})

export function RoomCard({
  room,
  onOpen
}: {
  room: BoardRoom
  onOpen: () => void
}): React.JSX.Element {
  // msLeft is measured by the main process when the board was fetched (every 30s and after each action).
  const left = room.msLeft !== undefined ? fmtLeft(room.msLeft) : null
  return (
    <button className={`room room-${room.status}`} onClick={onOpen}>
      <span className="room-number">{room.number}</span>
      <span className="room-type">{room.typeName}</span>
      <span className="room-status">{STATUS_LABEL[room.status]}</span>
      {room.stay && <span className="room-guest">{room.stay.guestName}</span>}
      {left && <span className="room-left">{left}</span>}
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
