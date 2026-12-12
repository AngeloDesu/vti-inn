export { formatPeso as peso } from '../../../shared/money'

/** "1,300" → 130000 centavos; blank → null. */
export function parsePesos(text: string): number | null {
  const t = text.replace(/,/g, '').trim()
  if (!t) return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0) throw new Error('Enter an amount in pesos')
  return Math.round(n * 100)
}

export const pesosInput = (centavos: number | null | undefined): string =>
  centavos === null || centavos === undefined ? '' : String(centavos / 100)

export function fmtLeft(ms: number): string {
  const mins = Math.ceil(Math.abs(ms) / 60_000)
  const h = Math.floor(mins / 60)
  const text = h ? `${h}h ${mins % 60}m` : `${mins}m`
  return ms < 0 ? `${text} overdue` : `${text} left`
}

const dt = new Intl.DateTimeFormat('en-PH', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
})
export const fmtTime = (ms: number | null | undefined): string => (ms ? dt.format(ms) : '—')

const pad = (n: number): string => String(n).padStart(2, '0')
export function toLocalInput(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export const fromLocalInput = (v: string): number => new Date(v).getTime()

export const toDateInput = (ms: number): string => toLocalInput(ms).slice(0, 10)
/** Local midnight of a yyyy-mm-dd string. */
export const fromDateInput = (v: string): number => new Date(`${v}T00:00`).getTime()
export const startOfToday = (): number => new Date(new Date().setHours(0, 0, 0, 0)).getTime()
export const DAY_MS = 86_400_000
