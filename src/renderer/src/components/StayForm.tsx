import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { call, tryCall, type Guest, type Stay } from '../lib/api'
import { fmtTime, fromLocalInput, peso, toLocalInput } from '../lib/format'
import { useBusy, useLoad, useNow } from '../lib/hooks'
import { Modal } from './Modal'

type Mode = 'walkin' | 'book'
const ID_TYPES = [
  '',
  "Driver's license",
  'National ID (PhilSys)',
  'Passport',
  'UMID',
  'SSS',
  'Voter ID',
  'Postal ID',
  'Other'
]

/** New walk-in (starts now, checked in) or advance booking. */
export function StayForm({
  mode,
  roomId,
  onDone,
  onCancel
}: {
  mode: Mode
  roomId?: number
  onDone: (s: Stay) => void
  onCancel: () => void
}): React.JSX.Element {
  const [rooms] = useLoad(() => call('catalog:rooms'))
  const [types] = useLoad(() => call('catalog:roomTypes'))
  // a walk-in starts now, so only rooms free right now are offered
  const [board] = useLoad(() =>
    mode === 'walkin' && !roomId ? call('board:get') : Promise.resolve(undefined)
  )
  const [guest, setGuest] = useState({
    id: undefined as number | undefined,
    full_name: '',
    phone: '',
    id_type: '',
    id_number: ''
  })
  const [search, setSearch] = useState('')
  const [matches, setMatches] = useState<Guest[]>([])
  const [room, setRoom] = useState<number | undefined>(roomId)
  const [stayType, setStayType] = useState<'short' | 'day'>('short')
  const [length, setLength] = useState(3)
  const [start, setStart] = useState(() => toLocalInput(Date.now()))
  const [notes, setNotes] = useState('')
  const [quote, setQuote] = useState<{ price?: number; error?: string }>({})
  const [busy, run] = useBusy()
  const now = useNow(30_000)

  const bookable = useMemo(() => {
    const priced = new Set(
      (types ?? []).filter((t) => t.rate_3h !== null && t.rate_day !== null).map((t) => t.id)
    )
    const free =
      board &&
      new Set(
        board.filter((b) => b.status === 'available' || b.status === 'dirty').map((b) => b.roomId)
      )
    return (rooms ?? []).filter(
      (r) => r.active && !r.out_of_order && priced.has(r.room_type_id) && (!free || free.has(r.id))
    )
  }, [rooms, types, board])
  const fixedRoom = roomId ? (rooms ?? []).find((r) => r.id === roomId) : undefined

  useEffect(() => {
    if (search.trim().length < 2) return
    const t = setTimeout(() => call('guests:search', search.trim()).then(setMatches, () => {}), 200)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    if (!room) return
    tryCall('stays:quote', room, stayType, length).then((r) =>
      setQuote(r.ok ? { price: r.data.basePrice } : { error: r.error })
    )
  }, [room, stayType, length])

  const shownMatches = search.trim().length >= 2 ? matches : []
  const shownQuote = room ? quote : {}
  const startMs = mode === 'walkin' ? now : fromLocalInput(start)
  const endMs = startMs + (stayType === 'short' ? length * 3_600_000 : length * 86_400_000)

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (!room) return
    run(async () => {
      // walk-ins often give no details; the stay still needs a guest row to hang the bill on
      const guestId = await call('guests:upsert', {
        ...guest,
        full_name: guest.full_name.trim() || 'Walk-in'
      })
      const input = { guestId, roomId: room, stayType, length, notes: notes || undefined }
      onDone(
        mode === 'walkin'
          ? await call('stays:walkIn', input)
          : await call('stays:create', { ...input, startAt: startMs })
      )
    })
  }

  const pickType = (t: 'short' | 'day'): void => {
    setStayType(t)
    setLength(t === 'short' ? 3 : 1)
  }

  return (
    <Modal title={mode === 'walkin' ? 'Walk-in check-in' : 'New booking'} onClose={onCancel} wide>
      <form onSubmit={submit}>
        <h3>Guest{mode === 'walkin' && <span className="muted"> (optional)</span>}</h3>
        <label>
          Find a returning guest (name or phone)
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type at least 2 letters"
          />
        </label>
        {shownMatches.length > 0 && (
          <div className="pick-list">
            {shownMatches.map((g) => (
              <button
                type="button"
                key={g.id}
                className="btn btn-sm"
                onClick={() => {
                  setGuest({
                    id: g.id,
                    full_name: g.full_name,
                    phone: g.phone ?? '',
                    id_type: g.id_type ?? '',
                    id_number: g.id_number ?? ''
                  })
                  setSearch('')
                }}
              >
                {g.full_name} {g.phone && <span className="muted">· {g.phone}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="row" style={{ marginTop: 10 }}>
          <label>
            {mode === 'walkin' ? 'Full name' : 'Full name *'}
            <input
              value={guest.full_name}
              onChange={(e) => setGuest({ ...guest, full_name: e.target.value })}
              placeholder={mode === 'walkin' ? 'Leave blank to log as "Walk-in"' : undefined}
              required={mode === 'book'}
            />
          </label>
          <label>
            Phone
            <input
              value={guest.phone}
              onChange={(e) => setGuest({ ...guest, phone: e.target.value })}
            />
          </label>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <label>
            ID type
            <select
              value={guest.id_type}
              onChange={(e) => setGuest({ ...guest, id_type: e.target.value })}
            >
              {ID_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t || '—'}
                </option>
              ))}
            </select>
          </label>
          <label>
            ID number
            <input
              value={guest.id_number}
              onChange={(e) => setGuest({ ...guest, id_number: e.target.value })}
            />
          </label>
        </div>
        {guest.id && <p className="muted">Returning guest — changes here update their record.</p>}

        <h3>Stay</h3>
        <div className="row">
          {roomId ? (
            <div>
              <div className="muted" style={{ fontSize: 13, marginBottom: 4 }}>
                Room
              </div>
              <b>{fixedRoom ? `${fixedRoom.number} — ${fixedRoom.type_name}` : '…'}</b>
            </div>
          ) : (
            <label>
              Room *
              <select
                value={room ?? ''}
                onChange={(e) => setRoom(Number(e.target.value) || undefined)}
                required
              >
                <option value="">Choose a room</option>
                {bookable.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.number} — {r.type_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div>
            <div className="muted" style={{ fontSize: 13, marginBottom: 4 }}>
              Type
            </div>
            <div className="seg" role="group" aria-label="Stay type">
              <button
                type="button"
                aria-pressed={stayType === 'short'}
                onClick={() => pickType('short')}
              >
                Short (hours)
              </button>
              <button
                type="button"
                aria-pressed={stayType === 'day'}
                onClick={() => pickType('day')}
              >
                Day (24h)
              </button>
            </div>
          </div>
          <label style={{ maxWidth: 140 }}>
            {stayType === 'short' ? 'Hours (min 3)' : 'Days'}
            <input
              type="number"
              min={stayType === 'short' ? 3 : 1}
              step={1}
              value={length}
              onChange={(e) => setLength(Number(e.target.value))}
              required
            />
          </label>
        </div>
        {mode === 'book' && (
          <div className="row" style={{ marginTop: 10 }}>
            <label>
              Arrival
              <input
                type="datetime-local"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                required
              />
            </label>
          </div>
        )}
        <label style={{ marginTop: 10 }}>
          Notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>

        <div className="card" style={{ marginTop: 16, marginBottom: 0 }}>
          {shownQuote.error ? (
            <p className="form-error">{shownQuote.error}</p>
          ) : (
            <dl className="kv">
              <dt>Starts</dt>
              <dd>{mode === 'walkin' ? 'Now' : fmtTime(startMs)}</dd>
              <dt>Ends</dt>
              <dd>{fmtTime(endMs)}</dd>
              <dt>Price</dt>
              <dd>
                <b>{shownQuote.price !== undefined ? peso(shownQuote.price) : '—'}</b>
              </dd>
            </dl>
          )}
          {stayType === 'day' && (
            <p className="note">
              Includes free snacks &amp; coffee, toothbrush &amp; toothpaste, and their own blanket.
            </p>
          )}
        </div>

        <div className="actions">
          <button className="btn btn-primary" disabled={busy || !room || !!shownQuote.error}>
            {mode === 'walkin' ? 'Check in now' : 'Save booking'}
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  )
}
