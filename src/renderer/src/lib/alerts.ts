import type { BoardRoom } from './api'

/** How long before a stay's end the front desk gets the first chime. */
export const WARN_MS = 15 * 60_000

export type EndAlert = { key: string; level: 'soon' | 'over'; room: BoardRoom }

/**
 * Checked-in stays that are about to end or already past their end time, minus the ones
 * staff acknowledged. The key includes the end time, so extending a stay re-arms its alert.
 */
export function endAlerts(rooms: BoardRoom[], now: number, acked: ReadonlySet<string>): EndAlert[] {
  return rooms.flatMap((room): EndAlert[] => {
    if ((room.status !== 'occupied' && room.status !== 'overdue') || !room.stay) return []
    const left = room.stay.endAt - now
    if (left > WARN_MS) return []
    const level = left <= 0 ? 'over' : 'soon'
    const key = `${room.stay.id}:${room.stay.endAt}:${level}`
    return acked.has(key) ? [] : [{ key, level, room }]
  })
}

let audio: AudioContext | undefined

/** A built-in chime (no sound file): two soft notes to warn, a louder six-note ring at time's up. */
export function ring(level: EndAlert['level']): void {
  audio ??= new AudioContext()
  const ctx = audio
  const notes = level === 'soon' ? [660, 880] : [880, 660, 880, 660, 880, 660]
  const volume = level === 'soon' ? 0.2 : 0.5
  notes.forEach((freq, i) => {
    const t = ctx.currentTime + i * 0.25
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 0.25)
  })
}
