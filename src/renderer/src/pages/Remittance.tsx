import { useState } from 'react'
import { createPortal } from 'react-dom'
import { call, type PeriodSummary, type Remittance as Row } from '../lib/api'
import { fmtTime, parsePesos, peso } from '../lib/format'
import { useBusy, useLoad, useNow } from '../lib/hooks'

type Printed = { remittance: Row; summary: PeriodSummary }

/** End-of-day turnover of the day's money to the owner, with a signed slip. */
export function Remittance({ onRemitted }: { onRemitted: () => void }): React.JSX.Element {
  const now = useNow(60_000)
  const [draft, reloadDraft] = useLoad(() => call('remit:draft'), [now])
  const [history, reloadHistory] = useLoad(() => call('remit:list'))
  const [settings] = useLoad(() => call('catalog:settings'))
  const [cash, setCash] = useState('')
  const [notes, setNotes] = useState('')
  const [printing, setPrinting] = useState<Printed | null>(null)
  const [busy, run] = useBusy()

  let counted: number | null = null
  let cashError = ''
  try {
    counted = parsePesos(cash)
  } catch (e) {
    cashError = (e as Error).message
  }
  const diff = draft && counted !== null ? counted - draft.cashExpected : null

  const print = (p: Printed): void => {
    setPrinting(p)
    // let React put the slip in the page before the print dialog snapshots it
    setTimeout(() => window.print(), 50)
  }

  const submit = (): void => {
    if (!draft || counted === null) return
    if (!confirm(`Remit ${peso(counted)} cash to the owner and close this period?`)) return
    run(async () => {
      const remittance = await call('remit:save', counted, notes || undefined)
      const detail = await call('remit:detail', remittance.id)
      setCash('')
      setNotes('')
      reloadDraft()
      reloadHistory()
      onRemitted()
      print(detail)
    })
  }

  return (
    <section>
      <div className="page-head">
        <h1>Remittance</h1>
      </div>

      {draft && (
        <div className="card">
          <h2>
            Since {draft.periodStart ? fmtTime(draft.periodStart) : 'the first payment'} — now
          </h2>
          {draft.byMethod.length === 0 ? (
            <p className="muted">No payments taken in this period.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Method</th>
                  <th className="num">Payments</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {draft.byMethod.map((m) => (
                  <tr key={m.method}>
                    <td>{m.method}</td>
                    <td className="num">{m.count}</td>
                    <td className="num">{peso(m.amount)}</td>
                  </tr>
                ))}
                <tr className="totals">
                  <td colSpan={2}>Total collected</td>
                  <td className="num">{peso(draft.total)}</td>
                </tr>
              </tbody>
            </table>
          )}
          <p className="remit-expected">
            Cash to hand over: <b>{peso(draft.cashExpected)}</b>
          </p>
          <p className="note">
            Keep the change fund in the drawer and count only the rest. GCash, Maya, card and bank
            payments are listed for checking but are not handed over.
          </p>

          <div className="row" style={{ marginTop: 12 }}>
            <label>
              Cash handed over (₱)
              <input
                inputMode="decimal"
                value={cash}
                onChange={(e) => setCash(e.target.value)}
                placeholder="0.00"
              />
            </label>
            <label>
              Notes
              <input value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          </div>
          {cashError && <p className="form-error">{cashError}</p>}
          {diff !== null && (
            <p className={diff === 0 ? 'remit-ok' : 'remit-off'}>
              {diff === 0
                ? 'Matches the cash recorded.'
                : diff > 0
                  ? `Over by ${peso(diff)}`
                  : `Short by ${peso(-diff)}`}
            </p>
          )}
          <div className="actions">
            <button
              className="btn btn-primary"
              disabled={busy || counted === null}
              onClick={submit}
            >
              Remit and print slip
            </button>
          </div>

          {draft.payments.length > 0 && (
            <details style={{ marginTop: 12 }}>
              <summary>All {draft.payments.length} payments in this period</summary>
              <PaymentTable summary={draft} />
            </details>
          )}
        </div>
      )}

      <div className="card">
        <h2>History</h2>
        {!history?.length ? (
          <p className="muted">No remittances yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Remitted</th>
                <th>By</th>
                <th className="num">Total collected</th>
                <th className="num">Cash expected</th>
                <th className="num">Cash handed over</th>
                <th className="num">Over / short</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {history.map((r) => (
                <tr key={r.id}>
                  <td>{fmtTime(r.period_end)}</td>
                  <td>{r.staff ?? '—'}</td>
                  <td className="num">{peso(r.total)}</td>
                  <td className="num">{peso(r.cash_expected)}</td>
                  <td className="num">{peso(r.cash_remitted)}</td>
                  <td className="num">{overShort(r.cash_remitted - r.cash_expected)}</td>
                  <td className="num">
                    <button
                      className="btn btn-sm"
                      onClick={() => call('remit:detail', r.id).then(print, () => {})}
                    >
                      Print slip
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {printing && settings && <Slip {...printing} innName={settings.inn_name} />}
    </section>
  )
}

const overShort = (d: number): string => (d === 0 ? '—' : d > 0 ? `+${peso(d)}` : `−${peso(-d)}`)

function PaymentTable({ summary }: { summary: PeriodSummary }): React.JSX.Element {
  return (
    <table>
      <thead>
        <tr>
          <th>Time</th>
          <th>Room</th>
          <th>Guest</th>
          <th>Method</th>
          <th>Staff</th>
          <th className="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        {summary.payments.map((p) => (
          <tr key={p.id}>
            <td>{fmtTime(p.at)}</td>
            <td>{p.room}</td>
            <td>{p.guest}</td>
            <td>{p.method}</td>
            <td>{p.staff ?? '—'}</td>
            <td className="num">{peso(p.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Printable remittance slip. Hidden on screen; shown only when printing. */
function Slip({
  remittance: r,
  summary,
  innName
}: Printed & { innName: string }): React.JSX.Element {
  return createPortal(
    <div className="print-area">
      <h2>{innName}</h2>
      <h3 style={{ marginTop: 14 }}>REMITTANCE SLIP</h3>
      <p>
        Period: {r.period_start ? fmtTime(r.period_start) : 'first payment'} –{' '}
        {fmtTime(r.period_end)}
        <br />
        Prepared by: {r.staff ?? '—'}
      </p>
      <table>
        <tbody>
          {summary.byMethod.map((m) => (
            <tr key={m.method}>
              <td>
                {m.method} ({m.count})
              </td>
              <td className="num">{peso(m.amount)}</td>
            </tr>
          ))}
          <tr className="totals">
            <td>Total collected</td>
            <td className="num">{peso(r.total)}</td>
          </tr>
          <tr>
            <td>Cash expected</td>
            <td className="num">{peso(r.cash_expected)}</td>
          </tr>
          <tr className="totals">
            <td>Cash handed over</td>
            <td className="num">{peso(r.cash_remitted)}</td>
          </tr>
          <tr>
            <td>Over / short</td>
            <td className="num">{overShort(r.cash_remitted - r.cash_expected)}</td>
          </tr>
        </tbody>
      </table>
      {r.notes && <p>Notes: {r.notes}</p>}
      {summary.payments.length > 0 && <PaymentTable summary={summary} />}
      <div className="slip-signs">
        <div>
          Turned over by
          <br />
          <br />
          ______________________
          <br />
          Front desk
        </div>
        <div>
          Received by
          <br />
          <br />
          ______________________
          <br />
          Owner
        </div>
      </div>
    </div>,
    document.body
  )
}
