import type Database from 'better-sqlite3'
import { applyGroupLayout } from './seed'

// Money columns are integer centavos; time columns are epoch milliseconds.
const V1 = `
create table users (
  id integer primary key,
  username text not null unique collate nocase,
  password_hash text not null,
  role text not null check (role in ('admin','frontdesk')),
  active integer not null default 1
);
create table room_types (
  id integer primary key,
  name text not null unique,
  description text not null default '',
  capacity integer not null default 1,
  rate_3h integer,
  rate_day integer,
  rate_extension_hour integer,
  active integer not null default 1
);
create table rooms (
  id integer primary key,
  number text not null unique,
  room_type_id integer not null references room_types(id),
  housekeeping text not null default 'clean' check (housekeeping in ('clean','dirty')),
  out_of_order integer not null default 0,
  active integer not null default 1
);
create table guests (
  id integer primary key,
  full_name text not null,
  phone text,
  id_type text,
  id_number text,
  notes text,
  created_at integer not null
);
create table stays (
  id integer primary key,
  guest_id integer not null references guests(id),
  room_id integer not null references rooms(id),
  stay_type text not null check (stay_type in ('short','day')),
  start_at integer not null,
  end_at integer not null check (end_at > start_at),
  base_price integer not null,
  extension_rate integer not null,
  status text not null check (status in ('booked','checked_in','checked_out','cancelled','no_show')),
  checked_in_at integer,
  checked_out_at integer,
  notes text,
  created_by integer references users(id),
  created_at integer not null
);
create index stays_room_time on stays(room_id, start_at, end_at);
create table addons (
  id integer primary key,
  name text not null,
  price integer not null,
  active integer not null default 1
);
create table menu_items (
  id integer primary key,
  name text not null,
  category text not null default '',
  price integer not null,
  available integer not null default 1
);
create table charges (
  id integer primary key,
  stay_id integer not null references stays(id),
  kind text not null check (kind in ('extension','overstay','addon','food','other')),
  description text not null,
  qty integer not null default 1,
  unit_price integer not null,
  amount integer not null,
  created_at integer not null,
  created_by integer references users(id),
  voided_at integer,
  voided_by integer references users(id)
);
create table payments (
  id integer primary key,
  stay_id integer not null references stays(id),
  amount integer not null check (amount > 0),
  method text not null check (method in ('Cash','Card','GCash','Maya','Bank transfer')),
  reference text,
  created_at integer not null,
  created_by integer references users(id)
);
create table settings (key text primary key, value text not null);
`

// V2: end-of-day remittances (cash turned in to the owner) and the reminder time.
const V2 = `
create table remittances (
  id integer primary key,
  period_start integer not null,
  period_end integer not null,
  total integer not null,
  cash_expected integer not null,
  cash_remitted integer not null check (cash_remitted >= 0),
  notes text,
  created_at integer not null,
  created_by integer references users(id)
);
insert or ignore into settings (key, value) values ('remit_time', '22:00');
`

// V3: the owner confirms receipt in the app, and each remittance is emailed to the owner as a PDF.
const V3 = `
alter table remittances add column received_at integer;
alter table remittances add column received_by integer references users(id);
alter table remittances add column emailed_at integer;
alter table remittances add column email_error text;
insert or ignore into settings (key, value) values ('owner_email', ''), ('smtp_user', ''), ('smtp_pass', '');
`

export function migrate(db: Database.Database): void {
  const version = db.pragma('user_version', { simple: true }) as number
  if (version < 1) {
    db.transaction(() => {
      db.exec(V1)
      db.pragma('user_version = 1')
    })()
  }
  if (version < 2) {
    db.transaction(() => {
      db.exec(V2)
      db.pragma('user_version = 2')
    })()
  }
  if (version < 3) {
    db.transaction(() => {
      db.exec(V3)
      db.pragma('user_version = 3')
    })()
  }
  if (version < 4) {
    db.transaction(() => {
      applyGroupLayout(db)
      db.pragma('user_version = 4')
    })()
  }
}
