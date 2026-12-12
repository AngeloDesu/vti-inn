import { useState } from 'react'
import { call } from '../lib/api'
import { DAY_MS, fmtTime, fromDateInput, peso, startOfToday, toDateInput } from '../lib/format'
import { useLoad } from '../lib/hooks'

export function Reports(): React.JSX.Element {
  const today = startOfToday()
  const [from, setFrom] = useState(toDateInput(today - 6 * DAY_MS))
  const [to, setTo] = useState(toDateInput(today))
  const [groupBy, setGroupBy] = useState<'day' | 'month'>('day')
  const f = fromDateInput(from)
  const t = fromDateInput(to) + DAY_MS
  const [day] = useLoad(() => call('reports:arrivalsDepartures', today))
  const [occ] = useLoad(() => call('reports:occupancy', f, Math.min(t, Date.now())), [f, t])
  const [rev] = useLoad(() => call('reports:revenue', f, t, groupBy), [f, t, groupBy])
  const [pay] = useLoad(() => call('reports:payments', f, t), [f, t])
  const [top] = useLoad(() => call('reports:topMenu', f, t), [f, t])

  const save = (name: string, rows: Record<string, unknown>[]): void =>
    void call('reports:saveCsv', `${name}-${from}-to-${to}`, rows).then(
      (file) => file && alert(`Saved to ${file}`),
      () => {}
    )
  const revTotal = (rev ?? []).reduce((s, r) => s + r.total, 0)
  const centsToPesos = <T extends Record<string, unknown>>(
    rows: T[],
    keys: string[]
  ): Record<string, unknown>[] =>
    rows.map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [k, keys.includes(k) ? (v as number) / 100 : v])
      )
    )

  return (
    <section>
      <div className="page-head">
        <h1>Reports</h1>
      </div>

      <div className="grid-2">
        <div className="card">
          <h2>Today&apos;s arrivals ({day?.arrivals.length ?? 0})</h2>
          {day?.arrivals.map((s) => (
            <div key={s.id}>
              {fmtTime(s.start_at)} · Room {s.room} · {s.guest}
            </div>
          ))}
        </div>
        <div className="card">
          <h2>Today&apos;s departures ({day?.departures.length ?? 0})</h2>
          {day?.departures.map((s) => (
            <div key={s.id}>
              {fmtTime(s.end_at)} · Room {s.room} · {s.guest}
            </div>
          ))}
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
        <div className="seg" role="group" aria-label="Group by">
          <button aria-pressed={groupBy === 'day'} onClick={() => setGroupBy('day')}>
            By day
          </button>
          <button aria-pressed={groupBy === 'month'} onClick={() => setGroupBy('month')}>
            By month
          </button>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="muted">Occupancy</div>
          <div className="stat">{occ === undefined ? '—' : `${Math.round(occ * 100)}%`}</div>
        </div>
        <div className="card">
          <div className="muted">Revenue</div>
          <div className="stat">{peso(revTotal)}</div>
        </div>
      </div>

      <div className="card">
        <div className="page-head" style={{ marginBottom: 8 }}>
          <h2>Revenue</h2>
          <button
            className="btn btn-sm"
            disabled={!rev?.length}
            onClick={() =>
              save(
                'revenue',
                centsToPesos(rev!, ['rooms', 'extensions', 'addons', 'food', 'total'])
              )
            }
          >
            Export CSV
          </button>
        </div>
        <table>
          <thead>
            <tr>
              <th>Period</th>
              <th className="num">Rooms</th>
              <th className="num">Extensions</th>
              <th className="num">Add-ons</th>
              <th className="num">Food</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {rev?.map((r) => (
              <tr key={r.period}>
                <td>{r.period}</td>
                <td className="num">{peso(r.rooms)}</td>
                <td className="num">{peso(r.extensions)}</td>
                <td className="num">{peso(r.addons)}</td>
                <td className="num">{peso(r.food)}</td>
                <td className="num">
                  <b>{peso(r.total)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rev?.length === 0 && <p className="empty">No revenue in this range.</p>}
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="page-head" style={{ marginBottom: 8 }}>
            <h2>Payments by method</h2>
            <button
              className="btn btn-sm"
              disabled={!pay?.length}
              onClick={() => save('payments', centsToPesos(pay!, ['amount']))}
            >
              Export CSV
            </button>
          </div>
          <table>
            <tbody>
              {pay?.map((p) => (
                <tr key={p.method}>
                  <td>{p.method}</td>
                  <td className="num">{p.count}×</td>
                  <td className="num">{peso(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card">
          <div className="page-head" style={{ marginBottom: 8 }}>
            <h2>Best-selling food</h2>
            <button
              className="btn btn-sm"
              disabled={!top?.length}
              onClick={() => save('food', centsToPesos(top!, ['amount']))}
            >
              Export CSV
            </button>
          </div>
          <table>
            <tbody>
              {top?.map((m) => (
                <tr key={m.item}>
                  <td>{m.item}</td>
                  <td className="num">{m.qty}×</td>
                  <td className="num">{peso(m.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
