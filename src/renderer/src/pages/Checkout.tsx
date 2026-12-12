import { useState, type FormEvent } from 'react'
import { Modal } from '../components/Modal'
import { Statement } from '../components/Statement'
import { call, PAYMENT_METHODS, type PaymentMethod, type User } from '../lib/api'
import { fmtTime, parsePesos, peso } from '../lib/format'
import { useBusy, useLoad } from '../lib/hooks'

/** The guest's bill: charges, payments, statement printing and checkout. */
export function Checkout({
  stayId,
  user,
  onClose,
  onDone
}: {
  stayId: number
  user: User
  onClose: () => void
  onDone: () => void
}): React.JSX.Element | null {
  const [bill, reload] = useLoad(() => call('billing:get', stayId), [stayId])
  const [settings] = useLoad(() => call('catalog:settings'))
  const [waive, setWaive] = useState(false)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('Cash')
  const [reference, setReference] = useState('')
  const [busy, run] = useBusy()

  if (!bill || !settings) return null
  const isAdmin = user.role === 'admin'
  const active = bill.stay.status === 'checked_in'
  const overstay = waive ? 0 : bill.overstayAmount
  const total = bill.total - bill.overstayAmount + overstay
  const balance = total - bill.paid

  const pay = (e: FormEvent): void => {
    e.preventDefault()
    run(async () => {
      const centavos = parsePesos(amount || String(balance / 100))
      if (!centavos) throw new Error('Enter an amount')
      await call('billing:addPayment', stayId, centavos, method, reference)
      setAmount('')
      setReference('')
      reload()
    })
  }

  const checkout = (override: boolean): Promise<void> =>
    run(async () => {
      if (override && !confirm(`Check out with ${peso(balance)} still unpaid?`)) return
      await call('billing:checkOut', stayId, { waiveOverstay: waive, overrideBalance: override })
      onDone()
    })

  return (
    <Modal title={`Bill — Room ${bill.room} · ${bill.guestName}`} onClose={onClose} wide>
      <dl className="kv">
        <dt>Stay</dt>
        <dd>
          {fmtTime(bill.stay.start_at)} – {fmtTime(bill.stay.end_at)} (
          {bill.stay.stay_type === 'day' ? 'day stay' : 'short stay'})
        </dd>
        <dt>Status</dt>
        <dd>
          <span className={`badge badge-${bill.stay.status}`}>
            {bill.stay.status.replace('_', ' ')}
          </span>
        </dd>
      </dl>
      {bill.inclusions && <p className="note">Included: {bill.inclusions}</p>}
      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th className="num">Qty</th>
            <th className="num">Price</th>
            <th className="num">Amount</th>
            {isAdmin && <th />}
          </tr>
        </thead>
        <tbody>
          {bill.lines.map((l, i) => (
            <tr key={l.id ?? `s${i}`}>
              <td>{l.description}</td>
              <td className="num">{l.qty}</td>
              <td className="num">{peso(l.unitPrice)}</td>
              <td className="num">{peso(l.amount)}</td>
              {isAdmin && (
                <td>
                  {l.id && (
                    <button
                      className="btn btn-sm btn-danger"
                      disabled={busy}
                      onClick={() =>
                        confirm(`Remove "${l.description}"?`) &&
                        run(async () => (await call('billing:removeCharge', l.id!), reload()))
                      }
                    >
                      Remove
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
          {bill.overstayHours > 0 && (
            <tr>
              <td>
                Overstay {bill.overstayHours}h (so far){' '}
                <label style={{ display: 'inline-flex', gap: 4, marginLeft: 8 }}>
                  <input
                    type="checkbox"
                    checked={waive}
                    onChange={(e) => setWaive(e.target.checked)}
                  />{' '}
                  Waive
                </label>
              </td>
              <td className="num">{bill.overstayHours}</td>
              <td className="num">{peso(bill.stay.extension_rate)}</td>
              <td className="num">{peso(overstay)}</td>
              {isAdmin && <td />}
            </tr>
          )}
          <tr className="totals">
            <td colSpan={3}>Total</td>
            <td className="num">{peso(total)}</td>
            {isAdmin && <td />}
          </tr>
          {bill.payments.map((p) => (
            <tr key={p.id}>
              <td colSpan={3}>
                Payment — {p.method}
                {p.reference ? ` (${p.reference})` : ''} · {fmtTime(p.created_at)}
              </td>
              <td className="num">−{peso(p.amount)}</td>
              {isAdmin && <td />}
            </tr>
          ))}
          <tr className="totals">
            <td colSpan={3}>Balance</td>
            <td className="num">{peso(balance)}</td>
            {isAdmin && <td />}
          </tr>
        </tbody>
      </table>

      {bill.stay.status !== 'cancelled' && bill.stay.status !== 'no_show' && (
        <form className="row" style={{ marginTop: 16 }} onSubmit={pay}>
          <label>
            Amount (₱)
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={balance > 0 ? String(balance / 100) : '0'}
              inputMode="decimal"
            />
          </label>
          <label>
            Method
            <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          <label>
            Reference (optional)
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. GCash ref no."
            />
          </label>
          <button className="btn" disabled={busy}>
            Add payment
          </button>
        </form>
      )}

      <div className="actions">
        <button className="btn" onClick={() => window.print()}>
          Print statement
        </button>
        {active && (
          <button
            className="btn btn-primary"
            disabled={busy || balance > 0}
            onClick={() => checkout(false)}
          >
            Check out
          </button>
        )}
        {active && isAdmin && balance > 0 && (
          <button className="btn btn-danger" disabled={busy} onClick={() => checkout(true)}>
            Check out with balance (override)
          </button>
        )}
        {active && balance > 0 && (
          <span className="muted">Collect {peso(balance)} before checkout.</span>
        )}
      </div>
      <Statement bill={bill} settings={settings} waiveOverstay={waive} />
    </Modal>
  )
}
