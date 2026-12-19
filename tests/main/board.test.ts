import { describe, expect, test } from 'vitest'
import { checkOut, addPayment } from '../../src/main/domain/billing'
import { getBoard, markClean, setOutOfOrder, type BoardRoom } from '../../src/main/domain/board'
import { createStay, walkIn } from '../../src/main/domain/stays'
import { H, T0, setup } from '../helpers'

const statusOf = (ctx: ReturnType<typeof setup>, n: string, now: number): BoardRoom =>
  getBoard(ctx.db, now).find((r) => r.number === n)!

describe('room board', () => {
  test('available by default, sorted numerically', () => {
    const ctx = setup()
    const board = getBoard(ctx.db, T0)
    expect(board).toHaveLength(26)
    expect(board.map((r) => r.number).slice(8, 11)).toEqual(['9', '10', '11'])
    expect(board.every((r) => r.status === 'available')).toBe(true)
  })

  test('occupied with time left, then overdue', () => {
    const ctx = setup()
    walkIn(
      ctx.db,
      ctx.desk,
      { guestId: ctx.guestId, roomId: ctx.room('2'), stayType: 'short', length: 3 },
      T0
    )
    const r = statusOf(ctx, '2', T0 + H)
    expect(r.status).toBe('occupied')
    expect(r.msLeft).toBe(2 * H)
    expect(r.stay?.guestName).toBe('Juan Dela Cruz')
    expect(statusOf(ctx, '2', T0 + 3 * H + 1).status).toBe('overdue')
  })

  test('reserved when a booking starts within 3 hours or is already due', () => {
    const ctx = setup()
    createStay(ctx.db, ctx.desk, {
      guestId: ctx.guestId,
      roomId: ctx.room('3'),
      stayType: 'short',
      startAt: T0 + 2 * H,
      length: 3
    })
    expect(statusOf(ctx, '3', T0).status).toBe('reserved')
    expect(statusOf(ctx, '3', T0 - 2 * H).status).toBe('available')
    expect(statusOf(ctx, '3', T0 + 2 * H + 1).status).toBe('reserved')
  })

  test('warns of a reservation in the next 24 hours, even on a free or occupied room', () => {
    const ctx = setup()
    const book = (room: string, startAt: number): void =>
      void createStay(ctx.db, ctx.desk, {
        guestId: ctx.guestId,
        roomId: ctx.room(room),
        stayType: 'short',
        startAt,
        length: 3
      })
    book('3', T0 + 10 * H)
    book('4', T0 + 30 * H)

    const free = statusOf(ctx, '3', T0)
    expect(free.status).toBe('available')
    expect(free.nextBooking).toEqual({ guestName: 'Juan Dela Cruz', startAt: T0 + 10 * H })

    walkIn(
      ctx.db,
      ctx.desk,
      { guestId: ctx.guestId, roomId: ctx.room('3'), stayType: 'short', length: 3 },
      T0
    )
    const busy = statusOf(ctx, '3', T0 + H)
    expect(busy.status).toBe('occupied')
    expect(busy.nextBooking?.startAt).toBe(T0 + 10 * H)

    // room 4's booking is 30 hours away: no warning until it is within 24
    expect(statusOf(ctx, '4', T0).nextBooking).toBeUndefined()
    expect(statusOf(ctx, '4', T0 + 7 * H).nextBooking?.startAt).toBe(T0 + 30 * H)
  })

  test('a reserved room does not repeat its own booking as a warning', () => {
    const ctx = setup()
    createStay(ctx.db, ctx.desk, {
      guestId: ctx.guestId,
      roomId: ctx.room('3'),
      stayType: 'short',
      startAt: T0 + 2 * H,
      length: 3
    })
    const r = statusOf(ctx, '3', T0)
    expect(r.status).toBe('reserved')
    expect(r.nextBooking).toBeUndefined()
  })

  test('dirty after checkout, clean after markClean', () => {
    const ctx = setup()
    const s = walkIn(
      ctx.db,
      ctx.desk,
      { guestId: ctx.guestId, roomId: ctx.room('2'), stayType: 'short', length: 3 },
      T0
    )
    addPayment(ctx.db, ctx.desk, s.id, 25000, 'Cash', undefined, T0)
    checkOut(ctx.db, ctx.desk, s.id, T0 + H)
    expect(statusOf(ctx, '2', T0 + H).status).toBe('dirty')
    markClean(ctx.db, ctx.desk, ctx.room('2'))
    expect(statusOf(ctx, '2', T0 + H).status).toBe('available')
  })

  test('out of order wins over a booking; admin only', () => {
    const ctx = setup()
    createStay(ctx.db, ctx.desk, {
      guestId: ctx.guestId,
      roomId: ctx.room('3'),
      stayType: 'short',
      startAt: T0,
      length: 3
    })
    expect(() => setOutOfOrder(ctx.db, ctx.desk, ctx.room('3'), true)).toThrow('Not allowed')
    setOutOfOrder(ctx.db, ctx.admin, ctx.room('3'), true)
    expect(statusOf(ctx, '3', T0).status).toBe('out_of_order')
  })

  test('inactive rooms are hidden', () => {
    const ctx = setup()
    ctx.db.prepare('update rooms set active = 0 where id = ?').run(ctx.room('26'))
    expect(getBoard(ctx.db, T0)).toHaveLength(25)
  })
})
