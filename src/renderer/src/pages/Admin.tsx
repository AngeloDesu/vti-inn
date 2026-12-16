import { useState, type FormEvent } from 'react'
import { call, type Addon, type MenuItem, type RoomType, type User } from '../lib/api'
import { parsePesos, peso, pesosInput } from '../lib/format'
import { useBusy, useLoad } from '../lib/hooks'

const TABS = ['Rates', 'Rooms', 'Add-ons', 'Menu', 'Users', 'Settings', 'Backups'] as const
type Tab = (typeof TABS)[number]

export function Admin({ user }: { user: User }): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('Rates')
  return (
    <section>
      <div className="page-head">
        <h1>Admin</h1>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Rates' && <Rates />}
      {tab === 'Rooms' && <Rooms />}
      {tab === 'Add-ons' && <Addons />}
      {tab === 'Menu' && <Menu />}
      {tab === 'Users' && <Users me={user} />}
      {tab === 'Settings' && <Settings />}
      {tab === 'Backups' && <Backups />}
    </section>
  )
}

function Rates(): React.JSX.Element {
  const [types, reload] = useLoad(() => call('catalog:roomTypes'))
  return (
    <>
      <p className="muted">
        Prices in pesos. Leave a rate blank if it isn&apos;t set yet — rooms of that type can&apos;t
        be booked until it is.
      </p>
      <table>
        <thead>
          <tr>
            <th>Room type</th>
            <th>Description</th>
            <th>3 hours (₱)</th>
            <th>1 day (₱)</th>
            <th>Extension / hour (₱)</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {types?.map((t) => (
            <RateRow key={t.id} type={t} onSaved={reload} />
          ))}
        </tbody>
      </table>
    </>
  )
}

function RateRow({ type, onSaved }: { type: RoomType; onSaved: () => void }): React.JSX.Element {
  const [v, setV] = useState({
    name: type.name,
    description: type.description,
    r3: pesosInput(type.rate_3h),
    rd: pesosInput(type.rate_day),
    rx: pesosInput(type.rate_extension_hour)
  })
  const [busy, run] = useBusy()
  const missing = !v.r3 || !v.rd || !v.rx
  const save = (): Promise<void> =>
    run(async () => {
      await call('catalog:updateRoomType', type.id, {
        name: v.name,
        description: v.description,
        rate_3h: parsePesos(v.r3),
        rate_day: parsePesos(v.rd),
        rate_extension_hour: parsePesos(v.rx)
      })
      onSaved()
    })
  const input = (k: keyof typeof v, w = 100): React.JSX.Element => (
    <input
      style={{ width: w }}
      value={v[k]}
      onChange={(e) => setV({ ...v, [k]: e.target.value })}
      inputMode={k.startsWith('r') ? 'decimal' : undefined}
    />
  )
  return (
    <tr>
      <td>{input('name', 150)}</td>
      <td>{input('description', 260)}</td>
      <td>{input('r3')}</td>
      <td>{input('rd')}</td>
      <td>{input('rx')}</td>
      <td>
        <button className="btn btn-sm btn-primary" disabled={busy} onClick={save}>
          Save
        </button>
        {missing && (
          <div className="muted" style={{ fontSize: 12 }}>
            Rate not set
          </div>
        )}
      </td>
    </tr>
  )
}

function Rooms(): React.JSX.Element {
  const [rooms, reload] = useLoad(() => call('catalog:rooms'))
  const [types] = useLoad(() => call('catalog:roomTypes'))
  const [busy, run] = useBusy()
  const [num, setNum] = useState('')
  const [typeId, setTypeId] = useState<number>()
  const update = (id: number, patch: Record<string, unknown>): Promise<void> =>
    run(async () => (await call('catalog:updateRoom', id, patch), reload()))
  const add = (e: FormEvent): void => {
    e.preventDefault()
    run(async () => (await call('catalog:addRoom', num, typeId!), setNum(''), reload()))
  }
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>Room</th>
            <th>Type</th>
            <th>Out of order</th>
            <th>In use</th>
          </tr>
        </thead>
        <tbody>
          {rooms?.map((r) => (
            <tr key={r.id}>
              <td>
                <b>{r.number}</b>
              </td>
              <td>
                <select
                  value={r.room_type_id}
                  disabled={busy}
                  onChange={(e) => update(r.id, { room_type_id: Number(e.target.value) })}
                >
                  {types?.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={!!r.out_of_order}
                  disabled={busy}
                  onChange={(e) => update(r.id, { out_of_order: e.target.checked })}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={!!r.active}
                  disabled={busy}
                  onChange={(e) => update(r.id, { active: e.target.checked })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="row" style={{ marginTop: 16 }} onSubmit={add}>
        <label>
          New room number
          <input value={num} onChange={(e) => setNum(e.target.value)} required />
        </label>
        <label>
          Type
          <select
            value={typeId ?? ''}
            onChange={(e) => setTypeId(Number(e.target.value) || undefined)}
            required
          >
            <option value="">Choose…</option>
            {types?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" disabled={busy}>
          Add room
        </button>
      </form>
    </>
  )
}

/** Shared editor for add-ons and menu items: name, optional category, price, on/off. */
function PricedList<T extends { id: number; name: string; price: number }>({
  items,
  hasCategory,
  isOn,
  onLabel,
  save,
  empty
}: {
  items: T[] | undefined
  hasCategory: boolean
  isOn: (x: T) => boolean
  onLabel: string
  save: (x: {
    id?: number
    name: string
    category?: string
    price: number
    on: boolean
  }) => Promise<unknown>
  empty: string
}): React.JSX.Element {
  const [busy, run] = useBusy()
  const [draft, setDraft] = useState({ name: '', category: '', price: '' })
  const add = (e: FormEvent): void => {
    e.preventDefault()
    run(async () => {
      const price = parsePesos(draft.price)
      if (price === null) throw new Error('Enter a price')
      await save({ name: draft.name, category: draft.category, price, on: true })
      setDraft({ name: '', category: '', price: '' })
    })
  }
  return (
    <>
      {items?.length === 0 && <p className="empty">{empty}</p>}
      {!!items?.length && (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              {hasCategory && <th>Category</th>}
              <th className="num">Price</th>
              <th>{onLabel}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((x) => (
              <tr key={x.id}>
                <td>{x.name}</td>
                {hasCategory && <td>{(x as unknown as MenuItem).category}</td>}
                <td className="num">{peso(x.price)}</td>
                <td>
                  <input
                    type="checkbox"
                    checked={isOn(x)}
                    disabled={busy}
                    onChange={(e) =>
                      run(() =>
                        save({
                          id: x.id,
                          name: x.name,
                          category: (x as unknown as MenuItem).category,
                          price: x.price,
                          on: e.target.checked
                        })
                      )
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form className="row" style={{ marginTop: 16 }} onSubmit={add}>
        <label>
          Name
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            required
          />
        </label>
        {hasCategory && (
          <label>
            Category
            <input
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              placeholder="e.g. Breakfast"
            />
          </label>
        )}
        <label>
          Price (₱)
          <input
            value={draft.price}
            onChange={(e) => setDraft({ ...draft, price: e.target.value })}
            required
            inputMode="decimal"
          />
        </label>
        <button className="btn" disabled={busy}>
          Add
        </button>
      </form>
    </>
  )
}

function Addons(): React.JSX.Element {
  const [items, reload] = useLoad(() => call('catalog:addons'))
  return (
    <PricedList<Addon>
      items={items}
      hasCategory={false}
      isOn={(a) => !!a.active}
      onLabel="Active"
      empty="No add-ons yet."
      save={async (x) => (
        await call('catalog:upsertAddon', { id: x.id, name: x.name, price: x.price, active: x.on }),
        reload()
      )}
    />
  )
}

function Menu(): React.JSX.Element {
  const [items, reload] = useLoad(() => call('catalog:menu'))
  return (
    <PricedList<MenuItem>
      items={items}
      hasCategory
      isOn={(m) => !!m.available}
      onLabel="Available"
      empty="No menu items yet. Add the breakfast menu below."
      save={async (x) => (
        await call('catalog:upsertMenuItem', {
          id: x.id,
          name: x.name,
          category: x.category,
          price: x.price,
          available: x.on
        }),
        reload()
      )}
    />
  )
}

function Users({ me }: { me: User }): React.JSX.Element {
  const [users, reload] = useLoad(() => call('users:list'))
  const [busy, run] = useBusy()
  const [nu, setNu] = useState({
    username: '',
    password: '',
    role: 'frontdesk' as 'frontdesk' | 'admin'
  })
  const [pw, setPw] = useState<{ id: number; value: string } | null>(null)
  const create = (e: FormEvent): void => {
    e.preventDefault()
    run(
      async () => (
        await call('users:create', nu.username, nu.password, nu.role),
        setNu({ ...nu, username: '', password: '' }),
        reload()
      )
    )
  }
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>Username</th>
            <th>Role</th>
            <th>Active</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users?.map((u) => (
            <tr key={u.id}>
              <td>{u.username}</td>
              <td>{u.role === 'admin' ? 'Admin' : 'Front desk'}</td>
              <td>
                <input
                  type="checkbox"
                  checked={!!u.active}
                  disabled={busy || u.id === me.id}
                  onChange={(e) =>
                    run(
                      async () => (await call('users:setActive', u.id, e.target.checked), reload())
                    )
                  }
                />
              </td>
              <td>
                {pw?.id === u.id ? (
                  <form
                    className="row"
                    onSubmit={(e) => {
                      e.preventDefault()
                      run(
                        async () => (await call('users:setPassword', u.id, pw.value), setPw(null))
                      )
                    }}
                  >
                    <input
                      type="password"
                      placeholder="New password (8+)"
                      value={pw.value}
                      onChange={(e) => setPw({ id: u.id, value: e.target.value })}
                      autoFocus
                    />
                    <button className="btn btn-sm" disabled={busy}>
                      Save
                    </button>
                  </form>
                ) : (
                  <button className="btn btn-sm" onClick={() => setPw({ id: u.id, value: '' })}>
                    Reset password
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Add staff account</h3>
      <form className="row" onSubmit={create}>
        <label>
          Username
          <input
            value={nu.username}
            onChange={(e) => setNu({ ...nu, username: e.target.value })}
            required
          />
        </label>
        <label>
          Password (8+ characters)
          <input
            type="password"
            value={nu.password}
            onChange={(e) => setNu({ ...nu, password: e.target.value })}
            required
            minLength={8}
          />
        </label>
        <label>
          Role
          <select
            value={nu.role}
            onChange={(e) => setNu({ ...nu, role: e.target.value as 'frontdesk' | 'admin' })}
          >
            <option value="frontdesk">Front desk</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button className="btn" disabled={busy}>
          Add
        </button>
      </form>
    </>
  )
}

function Settings(): React.JSX.Element | null {
  const [settings] = useLoad(() => call('catalog:settings'))
  if (!settings) return null
  return (
    <>
      <SettingsForm initial={settings} />
      <EmailSettings initial={settings} />
    </>
  )
}

/** Where remittance slips are emailed, and the Gmail account that sends them. */
function EmailSettings({ initial }: { initial: Record<string, string> }): React.JSX.Element {
  const [owner, setOwner] = useState(initial.owner_email ?? '')
  const [sender, setSender] = useState(initial.smtp_user ?? '')
  const [pass, setPass] = useState('')
  const [busy, run] = useBusy()
  const save = (): Promise<void> =>
    (async () => {
      await call('catalog:setSetting', 'owner_email', owner.trim())
      await call('catalog:setSetting', 'smtp_user', sender.trim())
      // blank keeps the saved password: the screens are never given it back
      if (pass) await call('catalog:setSetting', 'smtp_pass', pass.replace(/\s+/g, ''))
      setPass('')
    })()
  return (
    <form
      className="card"
      style={{ maxWidth: 640, display: 'grid', gap: 12 }}
      onSubmit={(e) => {
        e.preventDefault()
        run(async () => {
          await save()
          alert('Email settings saved.')
        })
      }}
    >
      <h2>Remittance email</h2>
      <p className="muted">
        Each remittance is also emailed to the owner as a PDF. It is sent from a Gmail account using
        a Gmail <b>app password</b> (Google Account → Security → 2-Step Verification → App
        passwords), not the normal password.
      </p>
      <label>
        Owner&apos;s email (receives the slips)
        <input type="email" value={owner} onChange={(e) => setOwner(e.target.value)} />
      </label>
      <label>
        Send from (Gmail address)
        <input type="email" value={sender} onChange={(e) => setSender(e.target.value)} />
      </label>
      <label>
        Gmail app password
        <input
          type="password"
          autoComplete="new-password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          placeholder={initial.smtp_pass_set ? 'Saved — leave blank to keep' : '16 letters'}
        />
      </label>
      <div className="actions">
        <button className="btn btn-primary" disabled={busy}>
          Save email settings
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await save()
              await call('remit:testEmail')
              alert(`Test email sent to ${owner}. Check the inbox (and spam).`)
            })
          }
        >
          Save and send test email
        </button>
      </div>
    </form>
  )
}

function SettingsForm({ initial }: { initial: Record<string, string> }): React.JSX.Element {
  const [v, setV] = useState(initial)
  const [busy, run] = useBusy()
  const fields: [string, string][] = [
    ['inn_name', 'Inn name (shown on the statement)'],
    ['inn_address', 'Address'],
    ['day_inclusions', 'Day-stay inclusions'],
    ['remit_time', 'Remittance time (24-hour, e.g. 22:00)']
  ]
  const save = (e: FormEvent): void => {
    e.preventDefault()
    run(async () => {
      for (const [k] of fields) await call('catalog:setSetting', k, v[k] ?? '')
      alert('Settings saved.')
    })
  }
  return (
    <form className="card" onSubmit={save} style={{ maxWidth: 640, display: 'grid', gap: 12 }}>
      {fields.map(([k, label]) => (
        <label key={k}>
          {label}
          <input value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </label>
      ))}
      <div>
        <button className="btn btn-primary" disabled={busy}>
          Save settings
        </button>
      </div>
    </form>
  )
}

function Backups(): React.JSX.Element {
  const [list, reload] = useLoad(() => call('backup:list'))
  const [busy, run] = useBusy()
  return (
    <>
      <div className="card">
        <p>
          The app saves an automatic backup once a day and keeps the last 30. For extra safety, use{' '}
          <b>Back up now</b> to save a copy to a USB drive regularly.
        </p>
        <div className="actions">
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const f = await call('backup:now')
                if (f) alert(`Backup saved to ${f}`)
                reload()
              })
            }
          >
            Back up now…
          </button>
          <button
            className="btn btn-danger"
            disabled={busy}
            onClick={() =>
              confirm(
                'Restore replaces ALL current data with the backup you choose. A copy of the current data is saved first. The app will restart. Continue?'
              ) && run(() => call('backup:restore'))
            }
          >
            Restore from backup…
          </button>
        </div>
      </div>
      <h3>Automatic backups</h3>
      {list?.length ? (
        <ul>
          {list.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : (
        <p className="muted">None yet.</p>
      )}
    </>
  )
}
