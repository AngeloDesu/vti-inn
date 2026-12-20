import { useState } from 'react'
import { call, type BoardRoom, type User } from '../lib/api'
import { fmtLeft, fmtTime, peso } from '../lib/format'
import { useBusy, useLoad, useNow } from '../lib/hooks'
import { roomLook } from '../lib/status'
import { Checkout } from '../pages/Checkout'
import { FoodOrderForm } from '../pages/FoodOrder'
import { Modal } from './Modal'
import { StayForm } from './StayForm'

type Sub = 'walkin' | 'book' | 'bill' | 'food' | null

/** Everything the front desk can do with one room: docked beside the room board, or a pop-up from the room monitor. */
export function StayPanel({
  room,
  docked,
  user,
  onClose,
  onChanged
}: {
  room: BoardRoom
  docked?: boolean
  user: User
  onClose: () => void
  onChanged: () => void
}): React.JSX.Element {
  const stayId = room.stay?.id
  const [bill, reloadBill] = useLoad(
    () => (stayId ? call('billing:get', stayId) : Promise.resolve(undefined)),
    [stayId]
  )
  const [addons] = useLoad(() => call('catalog:addons'))
  const [addonId, setAddonId] = useState<number>()
  const [sub, setSub] = useState<Sub>(null)
  const [busy, run] = useBusy()
  const now = useNow(30_000)

  const act = (fn: () => Promise<unknown>): Promise<void> =>
    run(async () => {
      await fn()
      onChanged()
      reloadBill()
    })
  const done = (): void => {
    setSub(null)
    onChanged()
    reloadBill()
  }
  const finished = (): void => {
    setSub(null)
    onChanged()
    // docked beside the board, stay on the room so the next step (extend, clean) is right there
    if (!docked) onClose()
  }

  const s = room.status
  const inHouse = s === 'occupied' || s === 'overdue'
  const ext = bill?.stay.extension_rate ?? 0
  const activeAddons = (addons ?? []).filter((a) => a.active)

  const overlay =
    sub === 'walkin' || sub === 'book' ? (
      <StayForm mode={sub} roomId={room.roomId} onCancel={() => setSub(null)} onDone={finished} />
    ) : sub === 'bill' && stayId ? (
      <Checkout stayId={stayId} user={user} onClose={done} onDone={finished} />
    ) : sub === 'food' && stayId ? (
      <FoodOrderForm
        stayId={stayId}
        title={`Food order — Room ${room.number}`}
        onClose={() => setSub(null)}
        onDone={done}
      />
    ) : null
  if (overlay && !docked) return overlay
  const { look, label } = roomLook(room)

  const body = (
    <>
      <p>
        <span className={`chip chip-${look}`}>{label}</span>
      </p>
      {room.stay && bill && (
        <dl className="kv">
          <dt>Guest</dt>
          <dd>
            {bill.guestName}
            {bill.guestPhone && <span className="muted"> · {bill.guestPhone}</span>}
          </dd>
          <dt>Stay</dt>
          <dd>
            {fmtTime(bill.stay.start_at)} – {fmtTime(bill.stay.end_at)}
          </dd>
          {inHouse && (
            <>
              <dt>Time</dt>
              <dd>{fmtLeft(bill.stay.end_at - now)}</dd>
            </>
          )}
          <dt>Balance</dt>
          <dd>
            {peso(bill.balance)} <span className="muted">of {peso(bill.total)}</span>
          </dd>
        </dl>
      )}
      {bill?.inclusions && inHouse && <p className="note">Hand over: {bill.inclusions}</p>}

      {(s === 'available' || s === 'dirty') && (
        <div className="actions">
          <button className="btn btn-primary" onClick={() => setSub('walkin')}>
            Walk-in
          </button>
          <button className="btn" onClick={() => setSub('book')}>
            Book for later
          </button>
          {s === 'dirty' && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => act(() => call('board:markClean', room.roomId))}
            >
              Mark clean
            </button>
          )}
        </div>
      )}

      {s === 'reserved' && stayId && (
        <div className="actions">
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() => act(() => call('stays:checkIn', stayId))}
          >
            Check in
          </button>
          <button className="btn" onClick={() => setSub('bill')}>
            Bill / take payment
          </button>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              confirm('Mark this booking as no-show?') && act(() => call('stays:noShow', stayId))
            }
          >
            No-show
          </button>
          <button
            className="btn btn-danger"
            disabled={busy}
            onClick={() =>
              confirm('Cancel this booking?') && act(() => call('stays:cancel', stayId))
            }
          >
            Cancel booking
          </button>
        </div>
      )}

      {inHouse && stayId && (
        <>
          <h3>Extend</h3>
          <div className="actions actions-3" style={{ marginTop: 0 }}>
            {[1, 2, 3].map((h) => (
              <button
                key={h}
                className="btn"
                disabled={busy}
                onClick={() => act(() => call('stays:extend', stayId, h))}
              >
                +{h}h ({peso(h * ext)})
              </button>
            ))}
          </div>
          {activeAddons.length > 0 && (
            <>
              <h3>Add-on</h3>
              <div className="row">
                <label>
                  Item
                  <select
                    value={addonId ?? ''}
                    onChange={(e) => setAddonId(Number(e.target.value) || undefined)}
                  >
                    <option value="">Choose…</option>
                    {activeAddons.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} — {peso(a.price)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="btn"
                  disabled={busy || !addonId}
                  onClick={() => act(() => call('billing:addAddon', stayId, addonId!, 1))}
                >
                  Add to bill
                </button>
              </div>
            </>
          )}
          <div className="actions">
            <button className="btn" onClick={() => setSub('food')}>
              Food order
            </button>
            <button className="btn btn-primary" onClick={() => setSub('bill')}>
              Bill &amp; check out
            </button>
          </div>
        </>
      )}

      {user.role === 'admin' && (
        <div className="actions">
          <button
            className="btn btn-sm"
            disabled={busy}
            onClick={() =>
              act(() => call('board:setOutOfOrder', room.roomId, s !== 'out_of_order'))
            }
          >
            {s === 'out_of_order' ? 'Put back in service' : 'Mark out of order'}
          </button>
        </div>
      )}
    </>
  )
  if (!docked)
    return (
      <Modal title={`Room ${room.number} · ${room.typeName}`} onClose={onClose}>
        {body}
      </Modal>
    )
  return (
    <>
      <aside className="side-panel" aria-label={`Room ${room.number}`}>
        <header className="side-panel-head">
          <h2>Room {room.number}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <p className="muted side-panel-type">{room.typeName}</p>
        {body}
      </aside>
      {overlay}
    </>
  )
}
