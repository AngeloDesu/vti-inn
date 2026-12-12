import { createPortal } from 'react-dom'
import type { Bill } from '../lib/api'
import { useNow } from '../lib/hooks'
import { fmtTime, peso } from '../lib/format'

/** Printable "Statement of Account". Hidden on screen; shown only when printing. */
export function Statement({
  bill,
  settings,
  waiveOverstay
}: {
  bill: Bill
  settings: Record<string, string>
  waiveOverstay: boolean
}): React.JSX.Element {
  const now = useNow(60_000)
  const overstay = waiveOverstay ? 0 : bill.overstayAmount
  const total = bill.total - bill.overstayAmount + overstay
  // Portalled to <body> so the modal's scroll box cannot clip the printout.
  return createPortal(
    <div className="print-area">
      <h2>{settings.inn_name}</h2>
      {settings.inn_address && <div>{settings.inn_address}</div>}
      <h3 style={{ marginTop: 14 }}>STATEMENT OF ACCOUNT</h3>
      <p>
        Guest: {bill.guestName}
        <br />
        Room: {bill.room} ({bill.roomType})
        <br />
        Stay: {fmtTime(bill.stay.start_at)} – {fmtTime(bill.stay.end_at)}
        <br />
        Printed: {fmtTime(now)}
      </p>
      <table>
        <thead>
          <tr>
            <th>Description</th>
            <th className="num">Qty</th>
            <th className="num">Price</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {bill.lines.map((l, i) => (
            <tr key={i}>
              <td>{l.description}</td>
              <td className="num">{l.qty}</td>
              <td className="num">{peso(l.unitPrice)}</td>
              <td className="num">{peso(l.amount)}</td>
            </tr>
          ))}
          {overstay > 0 && (
            <tr>
              <td>Overstay {bill.overstayHours}h</td>
              <td className="num">{bill.overstayHours}</td>
              <td className="num">{peso(bill.stay.extension_rate)}</td>
              <td className="num">{peso(overstay)}</td>
            </tr>
          )}
          <tr className="totals">
            <td colSpan={3}>Total</td>
            <td className="num">{peso(total)}</td>
          </tr>
          {bill.payments.map((p) => (
            <tr key={p.id}>
              <td colSpan={3}>
                Payment — {p.method}
                {p.reference ? ` (${p.reference})` : ''}
              </td>
              <td className="num">−{peso(p.amount)}</td>
            </tr>
          ))}
          <tr className="totals">
            <td colSpan={3}>Balance</td>
            <td className="num">{peso(total - bill.paid)}</td>
          </tr>
        </tbody>
      </table>
      {bill.inclusions && <p>Included: {bill.inclusions}</p>}
      <p style={{ marginTop: 24 }}>
        This is not an official receipt. Thank you for staying with us!
      </p>
    </div>,
    document.body
  )
}
