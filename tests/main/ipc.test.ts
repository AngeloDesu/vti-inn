import { describe, expect, test } from 'vitest'
import { openDb } from '../../src/main/db/open'
import { registerHandlers } from '../../src/main/ipc'
import { T0 } from '../helpers'

type Res = { ok: boolean; data?: unknown; error?: string }

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function harness() {
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => Promise<Res>>()
  const ipcMain = {
    handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => Promise<Res>) => handlers.set(ch, fn)
  }
  const db = openDb(':memory:')
  registerHandlers(ipcMain, db, {
    now: () => T0,
    backupDir: 'unused',
    dbFile: ':memory:',
    pickSavePath: async () => null,
    pickOpenPath: async () => null,
    restart: () => {}
  })
  const call = (ch: string, ...a: unknown[]): Promise<Res> => {
    const fn = handlers.get(ch)
    if (!fn) throw new Error(`no handler ${ch}`)
    return fn({}, ...a)
  }
  return { call, db }
}

describe('ipc', () => {
  test('requires login', async () => {
    const { call } = harness()
    expect(await call('stays:create', {})).toEqual({ ok: false, error: 'Please log in' })
    expect(await call('board:get')).toEqual({ ok: false, error: 'Please log in' })
  })

  test('first admin, login, and role enforcement', async () => {
    const { call } = harness()
    expect(await call('auth:needsFirstAdmin')).toEqual({ ok: true, data: true })
    expect((await call('auth:createFirstAdmin', 'owner', 'password1')).ok).toBe(true)
    expect(await call('auth:createFirstAdmin', 'evil', 'password1')).toEqual({
      ok: false,
      error: 'Not allowed'
    })
    expect((await call('users:create', 'desk', 'password1', 'frontdesk')).ok).toBe(true)
    await call('auth:logout')
    expect(await call('auth:login', 'desk', 'nope')).toEqual({
      ok: false,
      error: 'Wrong username or password'
    })
    expect((await call('auth:login', 'desk', 'password1')).ok).toBe(true)
    expect(await call('catalog:updateRoomType', 1, { rate_3h: 1 })).toEqual({
      ok: false,
      error: 'Not allowed'
    })
  })

  test('domain errors pass through; data comes back', async () => {
    const { call, db } = harness()
    db.prepare("update room_types set rate_day = null where name = '10 pax'").run()
    await call('auth:createFirstAdmin', 'owner', 'password1')
    const g = await call('guests:upsert', { full_name: 'Ana' })
    const room24 = ((await call('board:get')).data as { roomId: number; number: string }[]).find(
      (r) => r.number === '24'
    )!
    expect(
      await call('stays:walkIn', {
        guestId: g.data,
        roomId: room24.roomId,
        stayType: 'day',
        length: 1
      })
    ).toEqual({
      ok: false,
      error: 'Rate not set for this room type'
    })
    expect((await call('board:get')).data).toHaveLength(26)
  })
})
