# Inn Management Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Windows desktop app (one .exe installer) that a 24/7, 27-room inn's front desk uses for bookings, short/day stays, check-in/out, billing, food orders, housekeeping, reports and backups.

**Architecture:** Electron app. All data and business rules live in the **main process** (SQLite via better-sqlite3, plain TypeScript domain modules that take a `db` handle). The React renderer only calls a typed preload API (`window.api`) over IPC. The domain modules are pure enough to unit-test with vitest against an in-memory DB.

**Tech Stack:** Electron + electron-vite (React + TypeScript), better-sqlite3, vitest, electron-builder (NSIS).

**Spec:** `docs/superpowers/specs/2026-12-13-inn-management-design.md`

## Global Constraints

- Windows 11, single PC, fully offline. No server, no XAMPP.
- Money is INTEGER **centavos** everywhere. Display as `₱1,234.00`.
- Times are INTEGER **epoch milliseconds** (`start_at`, `end_at`, etc.). Displayed in local time.
- The inn is open 24/7: no fixed check-in or check-out times. 1 day = 24h from the stay's start.
- Short stay: 3h minimum. Extension and overstay: per hour **or part of an hour** (round up) at the room type's extension rate.
- Seed rates (₱): Single 250 / 750 / 100; Double 300 / 900 / 100; Premium 350 / 1300 / 100 (3h / day / ext per hour).
- Seed rooms: Single 2,3,4,9 · Double 1,6,7,8 · Premium 10,13–21 · 4 pax 11,12 · 6 pax 5 · 10 pax 22,23 · 20 pax 24–27 (27 rooms). Group types have NULL rates and **cannot be booked** until they're set.
- Seed add-on: "Blanket (short stay)" ₱100. Day-stay inclusions text: "Free snacks & coffee, toothbrush & toothpaste, own blanket".
- Payment methods: `Cash`, `Card`, `GCash`, `Maya`, `Bank transfer`.
- The printout is titled "Statement of Account" (never "Official Receipt"), with no VAT lines.
- `contextIsolation: true`, `nodeIntegration: false`. SQL only in the main process.
- No hard deletes: cancel or deactivate instead.
- Roles: `admin`, `frontdesk`. Admin-only: rates, rooms, add-ons, menu, users, settings, restore, removing charges, and checkout with a balance.

## Review Focus

1. **Stays across midnight:** a short stay 23:00→02:00 must block a booking starting 01:00 on the next calendar day. (Test in Task 5.)
2. **An extension running into the next guest:** extending must fail if it would overlap the next booking on that room. (Task 5.)
3. **Overstay edges:** checking out exactly on `end_at` charges nothing; 1 minute late charges 1 hour; 61 minutes late charges 2 hours. (Tasks 3 and 6.)
4. **Group rooms with no rates:** booking a 20 pax room must fail with the message "Rate not set for this room type". (Task 5.)
5. **Restoring a bad file:** restoring something that isn't an inn database must be rejected, and the current data must stay untouched. (Task 9.)

---

### Task 1: Scaffold the app, git, and the test runner

**Files:**
- Create: the project at the repo root `C:\Users\user\Downloads\vti` (keep `docs/` and `.claude/`)
- Create: `vitest.config.ts`, `tests/smoke.test.ts`, `.gitignore`

**Interfaces:**
- Produces: `npm run dev`, `npm test`, `npm run build:win`

- [ ] **Step 1:** `git init`. Scaffold with `npm create @quick-start/electron@latest inn-desk -- --template react-ts` in the scratchpad, then move its contents into the repo root. Install: `npm i better-sqlite3` and `npm i -D vitest @types/better-sqlite3 cross-env`.
- [ ] **Step 2:** Add `"postinstall": "electron-builder install-app-deps"` and `"test": "cross-env ELECTRON_RUN_AS_NODE=1 electron node_modules/vitest/vitest.mjs run"`. Tests run under Electron's own Node, so the better-sqlite3 binary built for Electron also works in tests.
- [ ] **Step 3:** Write `tests/smoke.test.ts`: `new Database(':memory:').prepare('select 1 as x').get()` equals `{ x: 1 }`.
- [ ] **Step 4:** Run `npm test`. Expected: 1 passed. Run `npm run dev`. Expected: the template window opens.
- [ ] **Step 5:** Commit: "scaffold electron app with sqlite and vitest".

### Task 2: Schema, migrations, and seed data

**Files:**
- Create: `src/main/db/open.ts`, `src/main/db/schema.ts`, `src/main/db/seed.ts`
- Test: `tests/main/db.test.ts`

**Interfaces:**
- Produces: `openDb(file: string): Database` (sets `journal_mode=WAL`, `foreign_keys=ON`, runs `migrate` then `seedIfEmpty`), `migrate(db)`, `seedIfEmpty(db)`. Tests use `openDb(':memory:')`.
- Tables and columns exactly as in the spec's "Data model". `PRAGMA user_version` is the schema version (1). Add `CHECK` constraints for the enums and an index on `stays(room_id, start_at, end_at)`.

- [ ] **Step 1: Failing tests**
  - `seeds 27 active rooms`: `select count(*) from rooms` → 27.
  - `room numbers map to types`: rooms 4→"Standard Single", 6→"Standard Double", 10→"Premium", 5→"6 pax", 24→"20 pax".
  - `seed rates`: Premium `rate_3h=35000, rate_day=130000, rate_extension_hour=10000`; "4 pax" rates all `null`.
  - `seed is idempotent`: calling `seedIfEmpty` twice still gives 27 rooms.
  - `blanket add-on seeded`: addons has `{name:'Blanket (short stay)', price:10000}`.
- [ ] **Step 2:** `npm test`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement the three files.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "add schema and seed data".

### Task 3: Money and pricing (pure functions)

**Files:**
- Create: `src/main/domain/pricing.ts`, `src/shared/money.ts` (shared with the renderer)
- Test: `tests/main/pricing.test.ts`

**Interfaces:**
- Produces:
  - `formatPeso(centavos: number): string`
  - `type Rates = { rate_3h: number|null; rate_day: number|null; rate_extension_hour: number|null }`
  - `quoteStay(rates: Rates, stayType: 'short'|'day', length: number /* hours for short, days for day */): { basePrice: number; extensionRate: number; durationMs: number }`. Throws `Error('Rate not set for this room type')` if a needed rate is null, `Error('Short stay is at least 3 hours')` if hours < 3, and `Error('Days must be a whole number ≥ 1')`.
  - `billableHours(fromMs: number, toMs: number): number`, which returns `0` if `toMs <= fromMs`, otherwise `Math.ceil((toMs-fromMs)/3_600_000)`.

- [ ] **Step 1: Failing tests**
  - `formatPeso(123400)` → `'₱1,234.00'`; `formatPeso(0)` → `'₱0.00'`.
  - Single short 3h → basePrice 25000, durationMs 10_800_000. Single short 5h → 25000 + 2×10000 = 45000.
  - Premium day ×2 → 260000, durationMs 172_800_000.
  - Short 2h throws "Short stay is at least 3 hours". Group (all null) throws "Rate not set for this room type".
  - `billableHours(t, t)` = 0; `(t, t+60_000)` = 1; `(t, t+61*60_000)` = 2.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. For `formatPeso`, use `Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'})`.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "add pricing and peso formatting".

### Task 4: Users and auth

**Files:**
- Create: `src/main/domain/auth.ts`
- Test: `tests/main/auth.test.ts`

**Interfaces:**
- Produces: `type User = { id: number; username: string; role: 'admin'|'frontdesk' }`; `needsFirstAdmin(db): boolean`; `createUser(db, username, password, role): User` (password ≥ 8 chars); `login(db, username, password): User | null` (inactive users → null); `setUserActive(db, id, active)`; `requireRole(user: User|null, role: 'admin'|'frontdesk'): void`. An admin also passes a `frontdesk` check. Failures throw `Error('Not allowed')`.
- Hash with `crypto.scryptSync(password, salt16, 64)`, stored as `salt:hash` hex. Compare with `timingSafeEqual`.

- [ ] **Step 1: Failing tests:** first-admin flag true on an empty DB and false after creating an admin; a correct login returns the user; a wrong password returns null; a deactivated user returns null; a short password throws; a duplicate username throws; `requireRole(frontdeskUser,'admin')` throws "Not allowed".
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "add users and auth".

### Task 5: Guests and stays (booking, overlap, check-in, extend, cancel)

**Files:**
- Create: `src/main/domain/guests.ts`, `src/main/domain/stays.ts`
- Test: `tests/main/stays.test.ts`

**Interfaces:**
- Consumes: `quoteStay` (Task 3), `User` (Task 4).
- Produces:
  - `upsertGuest(db, g: {id?; full_name; phone?; id_type?; id_number?; notes?}): number`; `searchGuests(db, q: string): Guest[]`; `guestHistory(db, guestId): Stay[]`.
  - `createStay(db, user, input: { guestId: number; roomId: number; stayType: 'short'|'day'; startAt: number; length: number; notes?: string }): Stay`. It validates the room is active and not out of order, quotes the price, sets `end_at = startAt + durationMs`, runs the overlap check, and inserts with status `booked`. Everything runs in one `db.transaction`.
  - `checkIn(db, user, stayId)` (booked → checked_in, sets `checked_in_at`); `walkIn(db, user, input)`, which is `createStay` with `startAt = now`, then `checkIn`.
  - `extendStay(db, user, stayId, hours: number)`, which adds `hours` to `end_at` (overlap check excludes itself) and inserts a charge `kind:'extension'`, `qty: hours`, `unit_price: extension_rate`.
  - `cancelStay(db, user, stayId)` (booked only → cancelled); `markNoShow(...)`.
  - `findOverlap(db, roomId, startAt, endAt, excludeStayId?): Stay | undefined`, which considers status `booked` or `checked_in` and uses `start_at < :end AND end_at > :start`.
- Errors (exact text): "Room is already booked for that time", "Rate not set for this room type", "Room is out of order".

- [ ] **Step 1: Failing tests**
  - A back-to-back booking is allowed: stay A ends at 14:00, so stay B on the same room can start at 14:00.
  - An overlapping booking throws "Room is already booked for that time".
  - **Review Focus 1:** a short stay 23:00→02:00 blocks a booking at 01:00 the next day.
  - **Review Focus 2:** an extension that would cross the next booking throws, and the end time stays unchanged.
  - **Review Focus 4:** booking room 24 (20 pax) throws "Rate not set for this room type".
  - A cancelled stay no longer blocks the room.
  - `walkIn` results in `status='checked_in'`. `extendStay(…, 2)` adds 7_200_000 to `end_at` and a ₱200 extension charge.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "add guests and stays with overlap protection".

### Task 6: Billing: add-ons, food, payments, the bill, checkout

**Files:**
- Create: `src/main/domain/billing.ts`, `src/main/domain/catalog.ts` (CRUD for room types, rooms, add-ons, menu items, settings)
- Test: `tests/main/billing.test.ts`

**Interfaces:**
- Consumes: `billableHours` (Task 3), stays (Task 5).
- Produces:
  - `addAddon(db, user, stayId, addonId, qty)`; `addFoodOrder(db, user, stayId, items: {menuItemId: number; qty: number}[])`, which writes one charge `kind:'food'` per item and only for `available` items; `addPayment(db, user, stayId, amount, method, reference?)`; `removeCharge(db, user, chargeId)` (admin only).
  - `getBill(db, stayId, nowMs): Bill`, where `Bill = { stay; lines: {kind; description; qty; unitPrice; amount}[]; overstayHours: number; overstayAmount: number; total: number; paid: number; balance: number; inclusions: string|null }`. The first line is the stay itself (`kind:'stay'`, amount `base_price`). Overstay is shown as a provisional line for a checked-in stay = `billableHours(end_at, now) × extension_rate`. `inclusions` is the day-stay text, or null for short stays.
  - `checkOut(db, user, stayId, nowMs, opts?: {waiveOverstay?: boolean; overrideBalance?: boolean})`, which writes the overstay charge unless waived, refuses if the balance is > 0 unless `overrideBalance` (admin only), sets `checked_out`, `checked_out_at`, and the room's `housekeeping='dirty'`.
  - catalog: `listRoomTypes`, `updateRoomType(db, user, id, patch)`, `listRooms`, `updateRoom`, `listAddons`/`upsertAddon`, `listMenu`/`upsertMenuItem`, `getSettings`/`setSetting`. Writes are admin only.
- Errors: "Balance must be paid before checkout", "Item not available", "Not allowed".

- [ ] **Step 1: Failing tests**
  - A day stay in Double for 1 day: the bill total is 90000, and `inclusions` contains "toothbrush".
  - A short stay plus a blanket add-on: total 25000 + 10000.
  - Food order 2× an item at ₱120: a food line with amount 24000.
  - **Review Focus 3:** checkout at exactly `end_at` → overstay 0. Checkout at `end_at + 1 min` → a ₱100 overstay charge. `end_at + 61 min` → ₱200. With `waiveOverstay` → no charge.
  - Checkout with a balance > 0 throws for front desk, and succeeds for an admin with `overrideBalance`.
  - After checkout, the room's housekeeping is `dirty`.
  - A front-desk user calling `updateRoomType` throws "Not allowed".
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "add billing, food orders, checkout".

### Task 7: Room board status

**Files:**
- Create: `src/main/domain/board.ts`
- Test: `tests/main/board.test.ts`

**Interfaces:**
- Produces: `getBoard(db, nowMs): BoardRoom[]`, where `BoardRoom = { roomId; number; typeName; status: 'available'|'reserved'|'occupied'|'overdue'|'dirty'|'out_of_order'; stay?: {id; guestName; startAt; endAt}; msLeft?: number }`.
- Order of precedence: out_of_order > occupied/overdue (a checked_in stay; overdue if `now > end_at`) > reserved (a booked stay starting within the next 3h or already due) > dirty > available. Sorted by room number as a number.

- [ ] **Step 1: Failing tests:** one test per status, plus "out of order wins over a booking" and "room 10 sorts after 9".
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement, and `markClean(db, user, roomId)` / `setOutOfOrder(db, user, roomId, flag)` (admin).
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "add room board status".

### Task 8: Reports and CSV

**Files:**
- Create: `src/main/domain/reports.ts`
- Test: `tests/main/reports.test.ts`

**Interfaces:**
- Produces: `arrivalsDepartures(db, dayStartMs)`; `occupancy(db, fromMs, toMs): number` (occupied room-hours ÷ (active bookable rooms × hours), 0–1); `revenue(db, fromMs, toMs, groupBy: 'day'|'month'): {period; rooms; extensions; addons; food; total}[]` (built from stays and charges of non-cancelled stays, bucketed by local date of `created_at`); `paymentsSummary(db, fromMs, toMs)` (by method); `topMenuItems(db, fromMs, toMs, limit)`; `toCsv(rows: object[]): string` (header from the keys; quote fields containing `,` `"` or a newline).

- [ ] **Step 1: Failing tests:** revenue split for one day with a stay, an extension, a blanket and food; occupancy of one room fully occupied for half the range among 2 rooms = 0.25; `toCsv([{a:'x,y',b:1}])` = `'a,b\n"x,y",1'`.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "add reports and csv export".

### Task 9: Backups and restore

**Files:**
- Create: `src/main/domain/backup.ts`
- Test: `tests/main/backup.test.ts` (use a temp dir from `fs.mkdtempSync`)

**Interfaces:**
- Produces: `backupNow(db, destFile): Promise<void>` (better-sqlite3's `db.backup`); `dailyBackup(db, dir, nowMs, keep = 30): Promise<string|null>` (writes `inn-YYYY-MM-DD.db` if today's file is missing, deletes the oldest beyond `keep`, and returns the path or null); `validateBackupFile(file): boolean` (opens it read-only and checks for the `stays` and `rooms` tables and `user_version >= 1`); `restoreFrom(currentFile, backupFile, dir): Promise<void>`, which validates the file, makes a safety backup of the current DB, and then copies the backup over it. The caller closes the DB first and relaunches the app afterward.

- [ ] **Step 1: Failing tests:** `dailyBackup` twice on the same day → one file; 35 days of files → 30 kept; **Review Focus 5:** `restoreFrom` with a text file throws "Not an inn database" and leaves the current DB unchanged (row count is the same).
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: "add backups and restore".

### Task 10: Main process, IPC, and preload API

**Files:**
- Modify: `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`
- Create: `src/main/ipc.ts`
- Test: `tests/main/ipc.test.ts`

**Interfaces:**
- Consumes: all domain modules.
- Produces: `registerHandlers(ipcMain, db, deps: { now: () => number; dataDir: string })`. It keeps the logged-in `User` in module state. Each channel is `domain:action` (e.g. `stays:create`) and returns `{ ok: true, data } | { ok: false, error: string }`, never throwing to the renderer. Every channel except `auth:*` requires a login. The preload exposes `window.api.<domain>.<action>(...)`, typed in `index.d.ts`.
- `index.ts`: opens `openDb(join(app.getPath('userData'),'inn.db'))`, runs `dailyBackup` at startup and every hour (the function no-ops if today's backup exists), and enforces a single instance via `app.requestSingleInstanceLock()` so two windows can't write at once. Printing goes through `webContents.print()`. CSV saving uses `dialog.showSaveDialog`.

- [ ] **Step 1: Failing tests** (use a fake `ipcMain` that records handlers): calling `stays:create` before login → `{ok:false, error:'Please log in'}`; a front-desk user calling `catalog:updateRoomType` → `{ok:false, error:'Not allowed'}`; a domain error is passed through as its message.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`. Expected: PASS. `npm run dev`: the app starts and `inn.db` appears in `%APPDATA%`.
- [ ] **Step 5:** Commit: "wire main process, ipc, preload".

### Task 11: UI shell, login, and room board

**Files:**
- Create: `src/renderer/src/App.tsx` (state-based page switch with a sidebar; no router library), `pages/Login.tsx`, `pages/FirstAdmin.tsx`, `pages/Board.tsx`, `components/RoomCard.tsx`, `components/StayPanel.tsx`, `styles.css`, `lib/api.ts` (an `unwrap()` that shows `error` as a toast)

- [ ] **Step 1:** On first run, the app shows the FirstAdmin page, then Login.
- [ ] **Step 2:** The board is a grid of 27 cards with a color per status, a time-left countdown (refreshed every 30s), and a legend. Clicking a card opens StayPanel with actions: Check in, Extend (+1/+2/+3h), Add-on, Food, Check out, Mark clean. Each action is disabled while its request is pending.
- [ ] **Step 3:** Verify with `npm run dev`: log in, and the board shows rooms 1–27 with the correct types. Note any problems found.
- [ ] **Step 4:** Commit: "add login and room board".

### Task 12: Bookings, check-in/walk-in, checkout and statement, guests

**Files:**
- Create: `pages/Bookings.tsx`, `components/StayForm.tsx`, `pages/Checkout.tsx`, `components/Statement.tsx` (print layout), `pages/Guests.tsx`

- [ ] **Step 1:** StayForm: guest search or create, room (only rooms whose type has rates), stay type, start (defaults to now), length (hours ≥ 3, or days ≥ 1). A live quote shows the end time and price before saving.
- [ ] **Step 2:** Checkout: bill lines, a provisional overstay line with a "Waive" toggle, the payments list, and an Add payment form (method dropdown with the 5 methods). The checkout button is disabled while the balance is > 0 (admins see "Override").
- [ ] **Step 3:** Statement: inn name and address from settings, "Statement of Account", guest, room, times, lines, total, paid, balance, and inclusions for day stays. Printed with `@media print`.
- [ ] **Step 4:** Verify with `npm run dev`: walk-in short stay in room 2 → add a blanket → extend 1h → pay → check out → room 2 shows Needs cleaning. Print preview looks right.
- [ ] **Step 5:** Commit: "add bookings, checkout, statement, guests".

### Task 13: Food orders, housekeeping, reports, admin

**Files:**
- Create: `pages/FoodOrder.tsx`, `pages/Housekeeping.tsx`, `pages/Reports.tsx`, `pages/Admin.tsx` (tabs: Room types & rates, Rooms, Add-ons, Menu, Users, Settings, Backups)

- [ ] **Step 1:** FoodOrder: pick an occupied room, then pick menu items with quantities. With an empty menu, show "No menu items yet. Add them in Admin → Menu."
- [ ] **Step 2:** Housekeeping: a list of dirty rooms with a "Mark clean" button.
- [ ] **Step 3:** Reports: a date range, then the tables from Task 8, each with an "Export CSV" button.
- [ ] **Step 4:** Admin: rates are entered in pesos and stored as centavos; an empty field = not set. Backups tab: "Back up now" (save dialog), "Restore" (confirm dialog → relaunch), and the list of automatic backups. Hidden from front-desk users.
- [ ] **Step 5:** Verify with `npm run dev`: set rates for 4 pax → room 11 becomes bookable. Add a menu item → order it for a room → it appears on the bill and in the report.
- [ ] **Step 6:** Commit: "add food, housekeeping, reports, admin".

### Task 14: Windows installer

**Files:**
- Modify: `electron-builder.yml` (appId, productName "Inn Desk" as a placeholder, NSIS, desktop shortcut, `oneClick: false`, `allowToChangeInstallationDirectory: true`)

- [ ] **Step 1:** `npm test` (all pass), then `npm run build:win`. Expected: `dist/*-setup.exe` is created.
- [ ] **Step 2:** Install it on this PC, launch from the desktop shortcut, create an admin, make a booking, close and reopen the app, and confirm the booking is still there. Uninstalling the app must keep `%APPDATA%` data (electron-builder's default).
- [ ] **Step 3:** Commit: "configure windows installer".
