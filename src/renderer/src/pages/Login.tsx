import { useState, type FormEvent } from 'react'
import { call, type User } from '../lib/api'
import { useBusy } from '../lib/hooks'
import bg from '../../../../assets/vti.jpg'

/** Sign-in screen; on first run it creates the owner (admin) account instead. */
export function Login({
  firstRun,
  onLogin
}: {
  firstRun: boolean
  onLogin: (u: User) => void
}): React.JSX.Element {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, run] = useBusy()

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    setError('')
    if (firstRun && password !== confirm) return setError('Passwords do not match')
    run(async () => {
      try {
        onLogin(
          firstRun
            ? await call('auth:createFirstAdmin', username, password)
            : await call('auth:login', username, password)
        )
      } catch (err) {
        setError((err as Error).message)
        throw err
      }
    })
  }

  return (
    <div
      className="auth"
      style={{
        backgroundImage: `linear-gradient(rgba(255,255,255,.6), rgba(255,255,255,.6)), url(${bg})`
      }}
    >
      <form className="auth-card" onSubmit={submit}>
        <h1>VTI Inn Desk</h1>
        <p className="muted">
          {firstRun ? 'Welcome! Create the owner account to get started.' : 'Sign in to continue.'}
        </p>
        <label>
          Username
          <input
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={firstRun ? 8 : undefined}
          />
        </label>
        {firstRun && (
          <label>
            Confirm password
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </label>
        )}
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary" disabled={busy}>
          {firstRun ? 'Create owner account' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}
