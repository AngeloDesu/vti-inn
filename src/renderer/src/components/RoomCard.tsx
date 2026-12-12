import type { BoardRoom } from '../lib/api'
import { fmtLeft } from '../lib/format'
import { STATUS_LABEL } from '../lib/status'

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
    </button>
  )
}
