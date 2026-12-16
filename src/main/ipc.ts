import type { IpcMain } from 'electron'
import { writeFileSync } from 'node:fs'
import type { Db } from './db/open'
import {
  createUser,
  listUsers,
  login,
  needsFirstAdmin,
  requireRole,
  setPassword,
  setUserActive,
  type Role,
  type User
} from './domain/auth'
import { backupNow, listBackups, restoreFrom, validateBackupFile } from './domain/backup'
import {
  addAddon,
  addFoodOrder,
  addPayment,
  checkOut,
  getBill,
  removeCharge,
  type PaymentMethod
} from './domain/billing'
import { getBoard, markClean, setOutOfOrder } from './domain/board'
import * as catalog from './domain/catalog'
import { guestHistory, searchGuests, upsertGuest, type GuestInput } from './domain/guests'
import type { StayType } from './domain/pricing'
import * as reports from './domain/reports'
import {
  deliverRemittances,
  listRemittances,
  markReceived,
  remit,
  remittanceDetail,
  remittanceDraft,
  slipHtml,
  type MailMessage
} from './domain/remittance'
import * as stays from './domain/stays'

export type IpcDeps = {
  now: () => number
  backupDir: string
  dbFile: string
  pickSavePath: (defaultName: string, ext: string) => Promise<string | null>
  pickOpenPath: () => Promise<string | null>
  /** Close the database and relaunch the app (after a restore). */
  restart: () => void
  /** Flash the taskbar button when the window is not in front (end-of-stay alerts). */
  attention?: () => void
  /** Render a page (the remittance slip) to PDF. */
  toPdf?: (html: string) => Promise<Buffer>
  /** Send an email with the owner's mail settings. */
  sendMail?: (m: MailMessage) => Promise<void>
}

// The handler map's inferred type is the renderer's API contract (see Handlers below).
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function createHandlers(db: Db, deps: IpcDeps) {
  let current: User | null = null
  const me = (): User => {
    if (!current) throw new Error('Please log in')
    return current
  }
  const admin = (): User => {
    const u = me()
    requireRole(u, 'admin')
    return u
  }
  const slip = (id: number): string =>
    slipHtml(remittanceDetail(db, id), catalog.getSettings(db).inn_name || 'Inn')
  const deliver = (): Promise<void> =>
    deps.sendMail && deps.toPdf
      ? deliverRemittances(db, deps.sendMail, deps.toPdf, deps.now())
      : Promise.resolve()

  return {
    'auth:needsFirstAdmin': () => needsFirstAdmin(db),
    'auth:createFirstAdmin': (username: string, password: string) => {
      if (!needsFirstAdmin(db)) throw new Error('Not allowed')
      return (current = createUser(db, username, password, 'admin'))
    },
    'auth:login': (username: string, password: string) => {
      current = login(db, username, password)
      if (!current) throw new Error('Wrong username or password')
      return current
    },
    'auth:logout': () => {
      current = null
    },
    'auth:me': () => current,

    'users:list': () => (admin(), listUsers(db)),
    'users:create': (username: string, password: string, role: Role) => (
      admin(),
      createUser(db, username, password, role)
    ),
    'users:setActive': (id: number, active: boolean) => {
      if (admin().id === id && !active) throw new Error('You cannot deactivate yourself')
      setUserActive(db, id, active)
    },
    'users:setPassword': (id: number, password: string) => (admin(), setPassword(db, id, password)),

    'board:get': () => (me(), getBoard(db, deps.now())),
    'remit:draft': () => (me(), remittanceDraft(db, deps.now())),
    'remit:save': (cashRemitted: number, notes?: string) => {
      const r = remit(db, me(), cashRemitted, notes, deps.now())
      void deliver() // email in the background; a failure is recorded and retried hourly
      return r
    },
    'remit:receive': (id: number) => markReceived(db, me(), id, deps.now()),
    'remit:slip': (id: number) => (me(), slip(id)),
    'remit:savePdf': async (id: number) => {
      me()
      if (!deps.toPdf) throw new Error('PDF is not available')
      const r = remittanceDetail(db, id).remittance
      const day = new Date(r.period_end).toISOString().slice(0, 10)
      const file = await deps.pickSavePath(`remittance-${day}.pdf`, 'pdf')
      if (file) writeFileSync(file, await deps.toPdf(slip(id)))
      return file
    },
    'remit:retryEmail': async () => (me(), await deliver()),
    'remit:testEmail': async () => {
      admin()
      const s = catalog.getSettings(db)
      if (!deps.sendMail) throw new Error('Email is not available')
      if (!s.owner_email || !s.smtp_user || !s.smtp_pass)
        throw new Error('Fill in all three email fields first')
      await deps.sendMail({
        to: s.owner_email,
        from: s.smtp_user,
        subject: 'VTI Inn Desk test email',
        html: '<p>Email from VTI Inn Desk is working. Remittance slips will arrive like this.</p>',
        attachments: []
      })
    },
    'remit:list': () => (me(), listRemittances(db)),
    'remit:detail': (id: number) => (me(), remittanceDetail(db, id)),
    'app:attention': () => (me(), deps.attention?.()),
    'board:markClean': (roomId: number) => markClean(db, me(), roomId),
    'board:setOutOfOrder': (roomId: number, flag: boolean) => setOutOfOrder(db, me(), roomId, flag),

    'guests:search': (q: string) => (me(), searchGuests(db, q)),
    'guests:upsert': (g: GuestInput) => (me(), upsertGuest(db, g, deps.now())),
    'guests:history': (guestId: number) => (me(), guestHistory(db, guestId)),

    'stays:get': (id: number) => (me(), stays.getStay(db, id)),
    'stays:list': (f: { from: number; to: number; status?: stays.StayStatus }) => (
      me(),
      stays.listStays(db, f)
    ),
    'stays:quote': (roomId: number, stayType: StayType, length: number) => (
      me(),
      stays.quoteForRoom(db, roomId, stayType, length)
    ),
    'stays:create': (input: stays.StayInput) => stays.createStay(db, me(), input, deps.now()),
    'stays:walkIn': (input: Omit<stays.StayInput, 'startAt'>) =>
      stays.walkIn(db, me(), input, deps.now()),
    'stays:checkIn': (id: number) => stays.checkIn(db, me(), id, deps.now()),
    'stays:extend': (id: number, hours: number) =>
      stays.extendStay(db, me(), id, hours, deps.now()),
    'stays:cancel': (id: number) => stays.cancelStay(db, me(), id),
    'stays:noShow': (id: number) => stays.markNoShow(db, me(), id),

    'billing:get': (stayId: number) => (me(), getBill(db, stayId, deps.now())),
    'billing:addAddon': (stayId: number, addonId: number, qty: number) =>
      addAddon(db, me(), stayId, addonId, qty, deps.now()),
    'billing:addFood': (stayId: number, items: { menuItemId: number; qty: number }[]) =>
      addFoodOrder(db, me(), stayId, items, deps.now()),
    'billing:addPayment': (
      stayId: number,
      amount: number,
      method: PaymentMethod,
      reference?: string
    ) => addPayment(db, me(), stayId, amount, method, reference, deps.now()),
    'billing:removeCharge': (chargeId: number) => removeCharge(db, me(), chargeId, deps.now()),
    'billing:checkOut': (
      stayId: number,
      opts?: { waiveOverstay?: boolean; overrideBalance?: boolean }
    ) => checkOut(db, me(), stayId, deps.now(), opts),

    'catalog:roomTypes': () => (me(), catalog.listRoomTypes(db)),
    'catalog:updateRoomType': (id: number, patch: Partial<Omit<catalog.RoomType, 'id'>>) =>
      catalog.updateRoomType(db, me(), id, patch),
    'catalog:rooms': () => (me(), catalog.listRooms(db)),
    'catalog:updateRoom': (id: number, patch: Parameters<typeof catalog.updateRoom>[3]) =>
      catalog.updateRoom(db, me(), id, patch),
    'catalog:addRoom': (number: string, roomTypeId: number) =>
      catalog.addRoom(db, me(), number, roomTypeId),
    'catalog:addons': () => (me(), catalog.listAddons(db)),
    'catalog:upsertAddon': (a: Parameters<typeof catalog.upsertAddon>[2]) =>
      catalog.upsertAddon(db, me(), a),
    'catalog:menu': () => (me(), catalog.listMenu(db)),
    'catalog:upsertMenuItem': (m: Parameters<typeof catalog.upsertMenuItem>[2]) =>
      catalog.upsertMenuItem(db, me(), m),
    'catalog:settings': () => (me(), catalog.publicSettings(db)),
    'catalog:setSetting': (key: string, value: string) => catalog.setSetting(db, me(), key, value),

    'reports:arrivalsDepartures': (dayStart: number) => (
      me(),
      reports.arrivalsDepartures(db, dayStart)
    ),
    'reports:occupancy': (from: number, to: number) => (me(), reports.occupancy(db, from, to)),
    'reports:revenue': (from: number, to: number, groupBy: 'day' | 'month') => (
      me(),
      reports.revenue(db, from, to, groupBy)
    ),
    'reports:payments': (from: number, to: number) => (me(), reports.paymentsSummary(db, from, to)),
    'reports:topMenu': (from: number, to: number) => (me(), reports.topMenuItems(db, from, to, 10)),
    'reports:saveCsv': async (name: string, rows: Record<string, unknown>[]) => {
      me()
      const file = await deps.pickSavePath(`${name}.csv`, 'csv')
      if (file) writeFileSync(file, '﻿' + reports.toCsv(rows)) // BOM so Excel reads ₱ correctly
      return file
    },

    'backup:list': () => (admin(), listBackups(deps.backupDir)),
    'backup:now': async () => {
      admin()
      const file = await deps.pickSavePath(
        `inn-backup-${new Date(deps.now()).toISOString().slice(0, 10)}.db`,
        'db'
      )
      if (file) await backupNow(db, file)
      return file
    },
    'backup:restore': async () => {
      admin()
      const file = await deps.pickOpenPath()
      if (!file) return false
      // Check before closing the live database, so a wrong file is reported and nothing changes.
      if (!validateBackupFile(file)) throw new Error('Not an inn database')
      db.close()
      try {
        await restoreFrom(deps.dbFile, file, deps.backupDir, deps.now())
      } finally {
        deps.restart() // the db handle is closed either way, so the app must restart
      }
      return true
    }
  }
}

export type Handlers = ReturnType<typeof createHandlers>
export type Channel = keyof Handlers
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

type IpcMainLike = Pick<IpcMain, 'handle'>

export function registerHandlers(ipcMain: IpcMainLike, db: Db, deps: IpcDeps): Handlers {
  const handlers = createHandlers(db, deps)
  for (const [channel, fn] of Object.entries(handlers)) {
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        return { ok: true, data: await (fn as (...a: unknown[]) => unknown)(...args) }
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) }
      }
    })
  }
  return handlers
}
