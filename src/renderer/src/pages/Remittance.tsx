import { useState } from 'react'
import { Modal } from '../components/Modal'
import { call, toast, type PeriodSummary, type Remittance as Row, type User } from '../lib/api'
import { fmtTime, parsePesos, peso } from '../lib/format'
import { useBusy, useLoad, useNow } from '../lib/hooks'

/** End-of-day turnover of the day's money to the owner: saved, emailed as a PDF, confirmed by the owner. */
export function Remittance({
  user,
  onChanged
}: {
  user: User
  onChanged: () => void
}): React.JSX.Element {
  const now = useNow(60_000)
  const [draft, reloadDraft] = useLoad(() => call('remit:draft'), [now])
  const [history, reloadHistory] = useLoad(() => call('remit:list'), [now])
  const [cash, setCash] = useState('')
  const [notes, setNotes] = useState('')
  const [viewing, setViewing] = useState<number | null>(null)
  const [busy, run] = useBusy()

  let counted: number | null = null
  let cashError = ''
  try {
    counted = parsePesos(cash)
  } catch (e) {
    cashError = (e as Error).message
  }
  const diff = draft && counted !== null ? counted - draft.cashExpected : null
  const refresh = (): void => (reloadDraft(), reloadHistory(), onChanged())

  const submit = (): void => {
    if (!draft || counted === null) return
    if (!confirm(`Remit ${peso(counted)} cash to the owner and close this period?`)) return
    run(async () => {
      await call('remit:save', counted, notes || undefined)
      setCash('')
      setNotes('')
      refresh()
      toast('Remitted. The owner can now see it, and it is being emailed.')
      // the email goes out in the background; show its result once it has had time to send
      setTimeout(reloadHistory, 15_000)
    })
  }

  const viewed = history?.find((r) => r.id === viewing)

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
              Remit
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
                <th className="num">Cash expected</th>
                <th className="num">Handed over</th>
                <th className="num">Over / short</th>
                <th>Owner</th>
                <th>Email</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {history.map((r) => (
                <tr key={r.id}>
                  <td>{fmtTime(r.period_end)}</td>
                  <td>{r.staff ?? '—'}</td>
                  <td className="num">{peso(r.cash_expected)}</td>
                  <td className="num">{peso(r.cash_remitted)}</td>
                  <td className="num">{overShort(r.cash_remitted - r.cash_expected)}</td>
                  <td>
                    {r.received_at ? (
                      <span className="remit-ok">Received</span>
                    ) : (
                      <span className="remit-wait">Waiting</span>
                    )}
                  </td>
                  <td>
                    <EmailStatus r={r} />
                  </td>
                  <td className="num">
                    <button className="btn btn-sm" onClick={() => setViewing(r.id)}>
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {viewed && (
        <SlipView
          r={viewed}
          isAdmin={user.role === 'admin'}
          onClose={() => setViewing(null)}
          onChanged={refresh}
        />
      )}
    </section>
  )
}

const overShort = (d: number): string => (d === 0 ? '—' : d > 0 ? `+${peso(d)}` : `−${peso(-d)}`)

function EmailStatus({ r }: { r: Row }): React.JSX.Element {
  if (r.emailed_at) return <span className="remit-ok">Sent</span>
  if (r.email_error)
    return (
      <span className="remit-off" title={r.email_error}>
        Not sent
      </span>
    )
  return <span className="muted">Sending…</span>
}

/** The slip as the owner sees it, with PDF download, receipt and email retry. */
function SlipView({
  r,
  isAdmin,
  onClose,
  onChanged
}: {
  r: Row
  isAdmin: boolean
  onClose: () => void
  onChanged: () => void
}): React.JSX.Element {
  const [html, reloadHtml] = useLoad(() => call('remit:slip', r.id), [r.id])
  const [busy, run] = useBusy()
  const act = (fn: () => Promise<unknown>): void =>
    void run(async () => {
      await fn()
      reloadHtml()
      onChanged()
    })

  return (
    <Modal title={`Remittance — ${fmtTime(r.period_end)}`} onClose={onClose} wide>
      {/* sandboxed: the slip is plain HTML and gets no scripts */}
      {/* mounted fresh per slip: a sandboxed frame does not repaint when srcdoc changes */}
      {html ? (
        <iframe
          key={html}
          className="slip-frame"
          sandbox=""
          srcDoc={html}
          title="Remittance slip"
        />
      ) : (
        <div className="slip-frame" />
      )}
      {!r.emailed_at && r.email_error && (
        <p className="form-error">Email not sent: {r.email_error}</p>
      )}
      <div className="actions">
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            act(async () => {
              const file = await call('remit:savePdf', r.id)
              if (file) toast(`Saved to ${file}`)
            })
          }
        >
          Download PDF
        </button>
        {isAdmin && !r.received_at && (
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              confirm('Confirm you received this cash?') && act(() => call('remit:receive', r.id))
            }
          >
            Mark received
          </button>
        )}
        {!r.emailed_at && (
          <button
            className="btn"
            disabled={busy}
            onClick={() => act(() => call('remit:retryEmail'))}
          >
            Try email again
          </button>
        )}
        {r.received_at && (
          <span className="muted">
            Received by {r.received_by_name} · {fmtTime(r.received_at)}
          </span>
        )}
      </div>
    </Modal>
  )
}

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
