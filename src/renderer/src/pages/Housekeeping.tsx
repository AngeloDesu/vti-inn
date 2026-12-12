import { call } from '../lib/api'
import { useBusy, useLoad } from '../lib/hooks'

export function Housekeeping(): React.JSX.Element {
  const [board, reload] = useLoad(() => call('board:get'))
  const [busy, run] = useBusy()
  const dirty = (board ?? []).filter((r) => r.status === 'dirty')
  const ooo = (board ?? []).filter((r) => r.status === 'out_of_order')

  return (
    <section>
      <div className="page-head">
        <h1>Housekeeping</h1>
      </div>
      <h3>Needs cleaning ({dirty.length})</h3>
      {dirty.length === 0 ? (
        <p className="empty">All rooms are clean.</p>
      ) : (
        <table>
          <tbody>
            {dirty.map((r) => (
              <tr key={r.roomId}>
                <td>
                  <b>Room {r.number}</b> <span className="muted">{r.typeName}</span>
                </td>
                <td className="num">
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() =>
                      run(async () => (await call('board:markClean', r.roomId), reload()))
                    }
                  >
                    Mark clean
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ooo.length > 0 && (
        <>
          <h3>Out of order ({ooo.length})</h3>
          <p className="muted">
            {ooo.map((r) => `Room ${r.number}`).join(', ')} — an admin can put these back in service
            from the room board.
          </p>
        </>
      )}
    </section>
  )
}
