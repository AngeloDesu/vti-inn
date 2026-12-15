import { useEffect, useState } from 'react'
import { EndWatch } from './components/EndWatch'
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
import { Reports } from './pages/Reports'

const PAGES = [
  ['board', 'Room board'],
  ['bookings', 'Reservation/Bookings'],
  ['guests', 'Guests'],
  ['food', 'Food orders'],
  ['housekeeping', 'Housekeeping'],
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
  const now = useNow(15_000)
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
        <div className="brand">{settings?.inn_name || 'Inn Desk'}</div>
        {visible.map(([id, label]) => (
          <button
            key={id}
            className={`nav-item ${page === id ? 'active' : ''}`}
            onClick={() => setPage(id)}
            aria-current={page === id}
          >
            {label}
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
        />
        {page === 'board' && <Board user={user} />}
        {page === 'bookings' && <Bookings user={user} />}
        {page === 'guests' && <Guests />}
        {page === 'food' && <FoodOrder />}
        {page === 'housekeeping' && <Housekeeping />}
        {page === 'reports' && <Reports />}
        {page === 'admin' && user.role === 'admin' && <Admin user={user} />}
      </main>
      <Toasts />
    </div>
  )
}
