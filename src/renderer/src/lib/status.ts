import { WARN_MS } from './alerts'
import type { BoardRoom } from './api'

export const STATUS_LABEL: Record<BoardRoom['status'], string> = {
  available: 'Available',
  reserved: 'Reserved',
  occupied: 'Occupied',
  overdue: 'Overdue',
  dirty: 'Needs cleaning',
  out_of_order: 'Out of order'
}

/** Status plus "Ending soon" (an occupied room within WARN_MS of its time out). */
export function roomLook(room: BoardRoom): { look: string; label: string } {
  const ending = room.status === 'occupied' && room.msLeft !== undefined && room.msLeft <= WARN_MS
  return ending
    ? { look: 'soon', label: 'Ending soon' }
    : { look: room.status, label: STATUS_LABEL[room.status] }
}
