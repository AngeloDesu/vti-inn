import { useState, type FormEvent } from 'react'
import { Modal } from '../components/Modal'
import { call, type Guest } from '../lib/api'
import { fmtTime, peso } from '../lib/format'
import { useBusy, useLoad } from '../lib/hooks'

export function Guests(): React.JSX.Element {
  const [q, setQ] = useState('')
  const [guests, reload] = useLoad(() => call('guests:search', q.trim()), [q])
  const [open, setOpen] = useState<Guest | null>(null)

  return (
    <section>
      <div className="page-head">
        <h1>Guests</h1>
      </div>
      <div className="toolbar">
        <label style={{ minWidth: 320 }}>
          Search name or phone
          <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </label>
      </div>
      {guests && guests.length === 0 && <p className="empty">No guests found.</p>}
      {guests && guests.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone</th>
              <th>ID</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {guests.map((g) => (
              <tr key={g.id}>
                <td>{g.full_name}</td>
                <td>{g.phone}</td>
                <td>{[g.id_type, g.id_number].filter(Boolean).join(' · ')}</td>
                <td className="num">
                  <button className="btn btn-sm" onClick={() => setOpen(g)}>
                    Open
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && <GuestDetail guest={open} onClose={() => (setOpen(null), reload())} />}
    </section>
  )
}

function GuestDetail({ guest, onClose }: { guest: Guest; onClose: () => void }): React.JSX.Element {
  const [g, setG] = useState({
    id: guest.id,
    full_name: guest.full_name,
    phone: guest.phone ?? '',
    id_type: guest.id_type ?? '',
    id_number: guest.id_number ?? '',
    notes: guest.notes ?? ''
  })
  const [history] = useLoad(() => call('guests:history', guest.id), [guest.id])
  const [busy, run] = useBusy()
  const save = (e: FormEvent): void => {
    e.preventDefault()
    run(async () => (await call('guests:upsert', g), onClose()))
  }
  const field = (k: keyof typeof g, label: string): React.JSX.Element => (
    <label>
      {label}
      <input
        value={g[k] as string}
        onChange={(e) => setG({ ...g, [k]: e.target.value })}
        required={k === 'full_name'}
      />
    </label>
  )
  return (
    <Modal title={guest.full_name} onClose={onClose} wide>
      <form onSubmit={save}>
        <div className="row">
          {field('full_name', 'Full name')}
          {field('phone', 'Phone')}
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          {field('id_type', 'ID type')}
          {field('id_number', 'ID number')}
        </div>
        <label style={{ marginTop: 10 }}>
          Notes
          <textarea
            value={g.notes}
            onChange={(e) => setG({ ...g, notes: e.target.value })}
            rows={2}
          />
        </label>
        <div className="actions">
          <button className="btn btn-primary" disabled={busy}>
            Save
          </button>
        </div>
      </form>
      <h3>Stay history</h3>
      {history?.length ? (
        <table>
          <thead>
            <tr>
              <th>Start</th>
              <th>Room</th>
              <th>Type</th>
              <th>Status</th>
              <th className="num">Room price</th>
            </tr>
          </thead>
          <tbody>
            {history.map((s) => (
              <tr key={s.id}>
                <td>{fmtTime(s.start_at)}</td>
                <td>{s.room}</td>
                <td>{s.stay_type === 'day' ? 'Day' : 'Short'}</td>
                <td>
                  <span className={`badge badge-${s.status}`}>{s.status.replace('_', ' ')}</span>
                </td>
                <td className="num">{peso(s.base_price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">No stays yet.</p>
      )}
    </Modal>
  )
}
