# Inn/Motel Management System: Design

Date: 2026-12-13
Status: approved 2026-12-13 (group-room rates and menu to follow)

## Intent

A desktop app for the front-desk staff of a single **24/7 inn** (27 rooms), so they can run daily operations
(rooms, bookings, check-in/out, billing, food orders, housekeeping, reports) on one Windows PC. It must install
like a normal app: no XAMPP, no server, no internet required.

## Goals

- One Windows installer (.exe); staff double-click an icon and work.
- At a glance, the room board shows the status of all 27 rooms.
- A room can never be double-booked for overlapping times.
- Check-out produces a correct bill: stay price + extensions + add-ons + food − payments.
- Data survives mistakes and PC trouble: automatic daily backups and a manual "Back up now" to any folder or USB drive.
- Staff logins with two roles: admin and front desk.

## Non-goals (v1)

- Several PCs sharing data, or access over a network or the cloud.
- Guests booking online, or channel managers (Booking.com, Agoda).
- Card terminal or online payment integration. Payments are recorded, not processed.
- Kitchen display, ingredient or stock inventory.
- Mobile app, multi-property, multi-language.

## Anti-goals (failure even if it "works")

- Losing or corrupting booking/payment data.
- Front-desk work taking more clicks than a paper logbook would.
- Needing a technician to install or start it.

## Constraints

- Windows 11, a single PC, offline.
- Dev machine has Node 24; no Rust and no extra toolchains.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **Electron + React + SQLite** | Big installer (~100 MB); uses existing Node; most common, so help is easy to find | **Chosen** by the user |
| Tauri + React + SQLite | ~10 MB installer, but needs Rust | Rejected: new toolchain |
| Python + PySide6 + SQLite | Native look, but more code for grids and a polished room board | Rejected |
| Laravel web app on XAMPP | Needs a server set up | Rejected: the user wants no XAMPP |

## Stack (decided)

- **Electron** with the **electron-vite** template (React + TypeScript).
- **SQLite** via **better-sqlite3**, run in the Electron main process. The database is one file at
  `%APPDATA%/<app>/inn.db` (`app.getPath('userData')`).
- **electron-builder** produces the NSIS Windows installer.
- Security: `contextIsolation: true`, `nodeIntegration: false`. The renderer talks to the main process only
  through a small preload API (`window.api.*`) over IPC. All SQL lives in the main process.
- Passwords are hashed with Node's built-in `crypto.scrypt` (no extra dependency).
- Tests: **vitest** on the main-process logic (overlap check, pricing, bill totals, backups).

## The inn (seed data, from the user)

Open 24/7, so there are no fixed check-in or check-out times. A stay starts whenever the guest arrives.

| Room type | Features | 3 hours | 1 day (24h) | Extension / hour | Rooms |
|---|---|---|---|---|---|
| Standard Single | half-size bed, 1 person, aircon | ₱250 | ₱750 | ₱100 | 2, 3, 4, 9 |
| Standard Double | queen bed, aircon | ₱300 | ₱900 | ₱100 | 1, 6, 7, 8 |
| Premium | queen bed, aircon, shower heater, TV with Netflix | ₱350 | ₱1,300 | ₱100 | 10, 13–21 |
| 4 pax | aircon | **TBD** | **TBD** | **TBD** | 11, 12 |
| 6 pax | aircon | **TBD** | **TBD** | **TBD** | 5 |
| 10 pax | aircon | **TBD** | **TBD** | **TBD** | 22, 23 |
| 20 pax | aircon | **TBD** | **TBD** | **TBD** | 24–27 |

Total: 27 rooms. All rates are editable on the Admin screen. **The group-room rates are still to come from the user.** Until they're set,
the app shows "Rate not set" and won't let staff book those rooms.

## Stay types & pricing

- **Short stay:** 3-hour minimum, at the room type's 3-hour rate.
- **Day stay:** 1 or more 24-hour days at the room type's daily rate. End time = start + 24h × days.
- **Extension:** ₱100 for each hour **or part of an hour** past the booked end time, for both stay types. Staff can add
  extensions at the desk, and at check-out the app charges any overstay automatically. (Our call: a part hour rounds up. Staff can
  remove the overstay charge if they choose to waive it.)
- **Day-stay inclusions** (free): snacks, coffee, toothbrush and toothpaste, and their own blanket. These are printed on the booking and the statement
  so staff know what to hand over.
- **Add-ons:** a blanket for a short stay costs **₱100**. The admin manages add-ons as a list (name, price), so more can be added later.
- Every booking stores an exact **start and end date-time**, so one overlap check covers both stay types.

## Food service (breakfast menu)

- The admin manages a **menu**: item name, price, category, and an available on/off switch. *The user will provide the menu items.*
- The front desk records an order against a guest's stay (room). Each item becomes a line on the bill.
- Our call: orders are charged to a room only in v1. Selling food to people who aren't staying (walk-in food sales) is not included.

## Currency & receipts

- Philippine peso, shown as `₱1,234.00` and stored as integer centavos (no floating-point rounding errors).
- Payment methods: Cash, Card, GCash, Maya, Bank transfer. Partial payments are allowed.
- Our call: the printout is titled **"Statement of Account"**, not "Official Receipt". There are no VAT lines in v1, because BIR-registered
  OR/VAT invoicing has its own legal requirements. It can be added later if the inn needs it.

## Screens

1. **Login.** On first run, the app asks for the admin account to be created.
2. **Room board (home).** A grid of the 27 rooms, colored by status: Available, Reserved (arriving soon), Occupied,
   Overdue (past its end time), Needs cleaning, Out of order. Occupied rooms show the time left. Clicking a room opens its current or next
   stay with quick actions: check in, extend, add add-on or food, check out, mark clean.
3. **Bookings.** A list with date and status filters, plus new/edit/cancel. The form takes guest (search or create), room,
   stay type, start time (defaults to now), and length (3h+ or N days). The end time and price are calculated automatically.
4. **Check-in.** Picks a booking (or a walk-in, which creates the booking on the spot), confirms the guest's ID details, and marks the stay checked-in.
5. **Check-out / Bill.** Lines for the stay, extensions, overstay, add-ons, and food. Payments are listed, then the balance.
   Checkout is blocked while the balance is above ₱0, unless an admin overrides it. On check-out, the room becomes Needs cleaning.
   The statement prints through Electron's print dialog.
6. **Guests.** Search, edit, and a guest's stay history.
7. **Food orders.** Pick a room with an active stay, tick items and quantities from the menu, and save.
8. **Housekeeping.** A list of rooms that need cleaning, each with a "Mark clean" button.
9. **Reports.** Today's check-ins and check-outs, occupancy %, revenue by day and month (split into rooms, extensions, add-ons, and food),
   and the best-selling menu items. Each report can be exported to CSV.
10. **Admin.** Room types and rates, rooms, add-ons, the menu, users, settings (inn name, address), and backups.

## Data model

- `users(id, username UNIQUE, password_hash, role['admin'|'frontdesk'], active)`
- `room_types(id, name, description, capacity, rate_3h, rate_day, rate_extension_hour, active)`. A rate can be NULL (not set).
- `rooms(id, number UNIQUE, room_type_id, housekeeping['clean'|'dirty'], out_of_order BOOL, active)`
- `guests(id, full_name, phone, id_type, id_number, notes, created_at)`
- `stays(id, guest_id, room_id, stay_type['short'|'day'], start_at, end_at, base_price, extension_rate,
   status['booked'|'checked_in'|'checked_out'|'cancelled'|'no_show'], checked_in_at, checked_out_at, notes, created_by, created_at)`.
   The prices are copied in at booking time, so a later rate change doesn't alter existing bills.
- `addons(id, name, price, active)`. Seeded with: Blanket (short stay), ₱100.
- `menu_items(id, name, category, price, available)`
- `charges(id, stay_id, kind['extension'|'overstay'|'addon'|'food'|'other'], description, qty, unit_price, amount, created_at, created_by)`
- `payments(id, stay_id, amount, method, reference, created_at, created_by)`
- `settings(key PRIMARY KEY, value)`

Room status on the board is **derived** from stays, the clock, and the housekeeping/out-of-order flags, so staff never set it by hand.

## Key rules

- **No double-booking:** a room can't take a stay that overlaps another `booked` or `checked_in` stay on that room
  (`new.start_at < existing.end_at AND new.end_at > existing.start_at`). Extending a stay runs the same check, so an extension can't
  run into the next guest's booking. The check runs inside a transaction in the main process.
- A short stay is at least 3h. A day stay is a whole number of 24h days.
- Room types without rates set can't be booked.
- Only admins can change rates, rooms, the menu, add-ons, or users, cancel paid items, or override checkout with a balance.
- Records are not hard-deleted. Stays are cancelled; rooms, menu items, and users are deactivated.

## Backups

- On app start, if no backup exists for today, the app copies the DB with SQLite's online backup API to
  `userData/backups/inn-YYYY-MM-DD.db` and keeps the last 30. Because the inn runs 24/7 and the app may never be closed,
  it also backs up once a day while running.
- "Back up now" and "Restore from file" are on the Admin screen. Restore asks for confirmation and makes a backup
  of the current data first.

## Left to the builder

- Folder layout, component structure, and styling (plain CSS is fine; no UI kit required).
- Exact IPC channel names.
- App name and icon (a placeholder until the user provides them).

## Still needed from the user (does not block the build)

1. Rates for the 4 pax, 6 pax, 10 pax, and 20 pax rooms (3h, day, extension).
2. The breakfast menu: items and prices.
