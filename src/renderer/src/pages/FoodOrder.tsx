import { useState } from 'react'
import { Modal } from '../components/Modal'
import { call } from '../lib/api'
import { peso } from '../lib/format'
import { useBusy, useLoad } from '../lib/hooks'

/** Page: pick an occupied room, then order. */
export function FoodOrder(): React.JSX.Element {
  const [board, reload] = useLoad(() => call('board:get'))
  const [stayId, setStayId] = useState<number>()
  const inHouse = (board ?? []).filter(
    (r) => (r.status === 'occupied' || r.status === 'overdue') && r.stay
  )
  const room = inHouse.find((r) => r.stay!.id === stayId)

  return (
    <section>
      <div className="page-head">
        <h1>Food orders</h1>
      </div>
      {inHouse.length === 0 ? (
        <p className="empty">
          No guests in-house right now. Food can be charged to an occupied room.
        </p>
      ) : (
        <div className="room-grid">
          {inHouse.map((r) => (
            <button
              key={r.roomId}
              className={`room room-${r.status}`}
              onClick={() => setStayId(r.stay!.id)}
            >
              <span className="room-number">{r.number}</span>
              <span className="room-guest">{r.stay!.guestName}</span>
            </button>
          ))}
        </div>
      )}
      {stayId && room && (
        <FoodOrderForm
          stayId={stayId}
          title={`Food order — Room ${room.number} · ${room.stay!.guestName}`}
          onClose={() => setStayId(undefined)}
          onDone={() => (setStayId(undefined), reload())}
        />
      )}
    </section>
  )
}

export function FoodOrderForm({
  stayId,
  title,
  onClose,
  onDone
}: {
  stayId: number
  title: string
  onClose: () => void
  onDone: () => void
}): React.JSX.Element {
  const [menu] = useLoad(() => call('catalog:menu'))
  const [qty, setQty] = useState<Record<number, number>>({})
  const [busy, run] = useBusy()
  const items = (menu ?? []).filter((m) => m.available)
  const clamp = (n: number): number => Math.max(0, Math.min(99, Math.trunc(n) || 0))
  const set = (id: number, n: number): void => setQty((q) => ({ ...q, [id]: clamp(n) }))
  const bump = (id: number, d: number): void =>
    setQty((q) => ({ ...q, [id]: clamp((q[id] ?? 0) + d) }))
  const chosen = items.filter((m) => qty[m.id] > 0)
  const total = chosen.reduce((sum, m) => sum + m.price * qty[m.id], 0)

  return (
    <Modal title={title} onClose={onClose} wide>
      {menu && items.length === 0 ? (
        <p className="empty">No menu items yet. An admin can add them in Admin → Menu.</p>
      ) : (
        <div className="menu-grid">
          {items.map((m) => (
            <div key={m.id} className="menu-item">
              <div>
                <b>{m.name}</b>
                {m.category && (
                  <div className="muted" style={{ fontSize: 12 }}>
                    {m.category}
                  </div>
                )}
              </div>
              <div>{peso(m.price)}</div>
              <div className="stepper">
                <button
                  className="btn btn-sm"
                  onClick={() => bump(m.id, -1)}
                  aria-label={`Fewer ${m.name}`}
                >
                  −
                </button>
                <input
                  value={qty[m.id] ?? 0}
                  onChange={(e) => set(m.id, Number(e.target.value))}
                  aria-label={`${m.name} quantity`}
                  inputMode="numeric"
                />
                <button
                  className="btn btn-sm"
                  onClick={() => bump(m.id, 1)}
                  aria-label={`More ${m.name}`}
                >
                  +
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="actions">
        <button
          className="btn btn-primary"
          disabled={busy || chosen.length === 0}
          onClick={() =>
            run(async () => {
              await call(
                'billing:addFood',
                stayId,
                chosen.map((m) => ({ menuItemId: m.id, qty: qty[m.id] }))
              )
              onDone()
            })
          }
        >
          Charge {peso(total)} to room
        </button>
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  )
}
