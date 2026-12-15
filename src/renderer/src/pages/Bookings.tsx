import { useState } from 'react'
import { StayForm } from '../components/StayForm'
import { call, type StayStatus, type User } from '../lib/api'
import { DAY_MS, fmtTime, fromDateInput, peso, startOfToday, toDateInput } from '../lib/format'
import { useBusy, useLoad } from '../lib/hooks'
import { Checkout } from './Checkout'

const STATUSES: ['' | StayStatus, string][] = [
  ['', 'All'],
  ['booked', 'Booked'],
  ['checked_in', 'Checked in'],
  ['checked_out', 'Checked out'],
  ['cancelled', 'Cancelled'],
  ['no_show', 'No-show']
]

export function Bookings({ user }: { user: User }): React.JSX.Element {
  const [from, setFrom] = useState(toDateInput(startOfToday() - DAY_MS))
  const [to, setTo] = useState(toDateInput(startOfToday() + 7 * DAY_MS))
  const [status, setStatus] = useState<'' | StayStatus>('')
  const [form, setForm] = useState<'walkin' | 'book' | null>(null)
  const [billFor, setBillFor] = useState<number | null>(null)
  const [rows, reload] = useLoad(
    () =>
      call('stays:list', {
        from: fromDateInput(from),
        to: fromDateInput(to) + DAY_MS,
        status: status || undefined
      }),
    [from, to, status]
  )
  const [busy, run] = useBusy()
  const act = (fn: () => Promise<unknown>): Promise<void> => run(async () => (await fn(), reload()))

  return (
    <section>
      <div className="page-head">
        <h1>Reservation/Bookings</h1>
        <div className="actions" style={{ marginTop: 0 }}>
          <button className="btn btn-primary" onClick={() => setForm('walkin')}>
            Walk-in
          </button>
          <button className="btn" onClick={() => setForm('book')}>
            New booking
          </button>
        </div>
      </div>
      <div className="toolbar">
        <label>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value as StayStatus)}>
            {STATUSES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rows && rows.length === 0 && <p className="empty">No stays in this range.</p>}
      {rows && rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Start</th>
              <th>End</th>
              <th>Room</th>
              <th>Guest</th>
              <th>Type</th>
              <th>Status</th>
              <th className="num">Room price</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{fmtTime(r.start_at)}</td>
                <td>{fmtTime(r.end_at)}</td>
                <td>
                  {r.room} <span className="muted">{r.room_type}</span>
                </td>
                <td>{r.guest}</td>
                <td>{r.stay_type === 'day' ? 'Day' : 'Short'}</td>
                <td>
                  <span className={`badge badge-${r.status}`}>{r.status.replace('_', ' ')}</span>
                </td>
                <td className="num">{peso(r.base_price)}</td>
                <td>
                  <div className="actions" style={{ marginTop: 0, justifyContent: 'flex-end' }}>
                    {r.status === 'booked' && (
                      <>
                        <button
                          className="btn btn-sm"
                          disabled={busy}
                          onClick={() => act(() => call('stays:checkIn', r.id))}
                        >
                          Check in
                        </button>
                        <button
                          className="btn btn-sm btn-danger"
                          disabled={busy}
                          onClick={() =>
                            confirm('Cancel this booking?') && act(() => call('stays:cancel', r.id))
                          }
                        >
                          Cancel
                        </button>
                      </>
                    )}
                    <button className="btn btn-sm" onClick={() => setBillFor(r.id)}>
                      Bill
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {form && (
        <StayForm
          mode={form}
          onCancel={() => setForm(null)}
          onDone={() => (setForm(null), reload())}
        />
      )}
      {billFor && (
        <Checkout
          stayId={billFor}
          user={user}
          onClose={() => (setBillFor(null), reload())}
          onDone={() => (setBillFor(null), reload())}
        />
      )}
    </section>
  )
}
