import { useEffect, useState } from 'react'
import logo from './assets/logo.png'
import { EndWatch } from './components/EndWatch'
import { ring } from './lib/alerts'
import { remitDue } from './lib/remit'
import { Toasts } from './components/Toasts'
import { call, type User } from './lib/api'
import { useLoad, useNow } from './lib/hooks'
import { Admin } from './pages/Admin'
import { Board } from './pages/Board'
import { Bookings } from './pages/Bookings'
import { FoodOrder } from './pages/FoodOrder'
import { Guests } from './pages/Guests'
import { Housekeeping } from './pages/Housekeeping'
import { Login } from './pages/Login'
import { Remittance } from './pages/Remittance'
import { Reports } from './pages/Reports'

const PAGES = [
  ['board', 'Room board'],
  ['bookings', 'Reservation/Bookings'],
  ['guests', 'Guests'],
  ['food', 'Food orders'],
  ['housekeeping', 'Housekeeping'],
  ['remit', 'Remittance'],
  ['reports', 'Reports'],
  ['admin', 'Admin']
] as const
type Page = (typeof PAGES)[number][0]

const clock = new Intl.DateTimeFormat('en-PH', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
})

export default function App(): React.JSX.Element {
  const [user, setUser] = useState<User | null>(null)
  const [firstRun, setFirstRun] = useState<boolean | null>(null)
  const [page, setPage] = useState<Page>('board')
  const [monitor, setMonitor] = useState(false)
  const [watch, setWatch] = useState({ occupied: 0, alerts: 0 })
  const [remitTick, setRemitTick] = useState(0)
  const now = useNow(15_000)
  const [remits] = useLoad(
    () => (user ? call('remit:list') : Promise.resolve(undefined)),
    [user, remitTick, Math.floor(now / 60_000)]
  )
  const waiting = remits?.filter((r) => !r.received_at).length ?? 0
  const [settings] = useLoad(
    () => (user ? call('catalog:settings') : Promise.resolve(undefined)),
    [user]
  )

  useEffect(() => {
    call('auth:needsFirstAdmin').then(setFirstRun, () => setFirstRun(false))
  }, [])

  if (firstRun === null) return <Toasts />
  if (!user)
    return (
      <>
        <Login
          firstRun={firstRun}
          onLogin={(u) => (setUser(u), setFirstRun(false), setPage('board'))}
        />
        <Toasts />
      </>
    )

  const logout = (): void => void call('auth:logout').finally(() => setUser(null))
  const visible = PAGES.filter(([id]) => id !== 'admin' || user.role === 'admin')

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <img src={logo} alt="" />
          <div>
            VTI Inn Desk
            {settings?.inn_name && <div className="brand-sub">{settings.inn_name}</div>}
          </div>
        </div>
        {visible.map(([id, label]) => (
          <button
            key={id}
            className={`nav-item ${page === id ? 'active' : ''}`}
            onClick={() => setPage(id)}
            aria-current={page === id}
          >
            {label}
            {id === 'remit' && user.role === 'admin' && waiting > 0 && (
              <span className="nav-badge nav-badge-alert" title={`${waiting} waiting for you`}>
                {waiting}
              </span>
            )}
          </button>
        ))}
        <div className="nav-sep" />
        <button
          className={`nav-item nav-monitor ${monitor ? 'active' : ''}`}
          onClick={() => setMonitor((m) => !m)}
          aria-pressed={monitor}
        >
          Room monitor
          <span
            className={`nav-badge ${watch.alerts ? 'nav-badge-alert' : ''}`}
            title={`${watch.occupied} occupied, ${watch.alerts} need attention`}
          >
            {watch.alerts || watch.occupied}
          </span>
        </button>
        <div className="sidebar-foot">
          <div className="clock">{clock.format(now)}</div>
          <div className="muted">
            {user.username} · {user.role === 'admin' ? 'Admin' : 'Front desk'}
          </div>
          <button className="btn btn-ghost" onClick={logout}>
            Sign out
          </button>
        </div>
      </nav>
      <main className={`content${monitor ? ' with-monitor' : ''}`}>
        <EndWatch
          user={user}
          monitorOpen={monitor}
          onCloseMonitor={() => setMonitor(false)}
          onCounts={setWatch}
          banner={
            <RemitReminder
              lastEnd={remits && { end: remits[0]?.period_end }}
              tick={remitTick}
              onGo={() => setPage('remit')}
              hidden={page === 'remit'}
            />
          }
        />
        {page === 'board' && <Board user={user} />}
        {page === 'bookings' && <Bookings user={user} />}
        {page === 'guests' && <Guests />}
        {page === 'food' && <FoodOrder />}
        {page === 'housekeeping' && <Housekeeping />}
        {page === 'remit' && (
          <Remittance user={user} onChanged={() => setRemitTick((t) => t + 1)} />
        )}
        {page === 'reports' && <Reports />}
        {page === 'admin' && user.role === 'admin' && <Admin user={user} />}
      </main>
      <Toasts />
    </div>
  )
}

const timeLabel = new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' })

/** "Time to remit" bar: shows (with one chime) once the remittance time passes, until they remit. */
function RemitReminder({
  lastEnd: last,
  tick,
  hidden,
  onGo
}: {
  /** undefined while loading; `end` is undefined before the first remittance */
  lastEnd: { end: number | undefined } | undefined
  tick: number
  hidden: boolean
  onGo: () => void
}): React.JSX.Element | null {
  const now = useNow(60_000)
  const [settings] = useLoad(() => call('catalog:settings'), [tick])
  const [snoozedUntil, setSnoozedUntil] = useState(0)
  const time = settings?.remit_time || '22:00'
  const due = !!last && remitDue(time, now, last.end)

  useEffect(() => {
    if (due) ring('soon')
  }, [due])

  if (!due || hidden || now < snoozedUntil) return null
  const [h, m] = time.split(':').map(Number)
  return (
    <div className="end-alert end-alert-soon">
      <span>
        It&apos;s past {timeLabel.format(new Date(2000, 0, 1, h || 22, m || 0))} — time to remit
        today&apos;s money.
      </span>
      <button className="btn btn-sm" onClick={onGo}>
        Remit now
      </button>
      <button className="btn btn-sm" onClick={() => setSnoozedUntil(now + 15 * 60_000)}>
        Later
      </button>
    </div>
  )
}
