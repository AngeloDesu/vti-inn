import type { BoardRoom } from './api'

export const STATUS_LABEL: Record<BoardRoom['status'], string> = {
  available: 'Available',
  reserved: 'Reserved',
  occupied: 'Occupied',
  overdue: 'Overdue',
  dirty: 'Needs cleaning',
  out_of_order: 'Out of order'
}
