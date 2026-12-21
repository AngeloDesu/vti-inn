# VTI Inn Desk

Front-desk app for Victoria's Travellers Inn: room board, stays, bookings, checkout, food orders, housekeeping, reports and remittance.

## Set up the app on another PC

### 1. Install

1. Copy `inn-desk-1.0.0-setup.exe` to the new PC (USB drive, Google Drive, etc.).
   It is made on the developer PC in `release\` (see "Build the installer" below).
2. Double-click it. If Windows shows "Windows protected your PC", click **More info → Run anyway**
   (the installer is not code-signed, so Windows does not recognise it yet).
3. Pick the install folder (the default is fine) and finish. A **VTI Inn Desk** shortcut is put on the desktop and in the Start menu.

### 2a. New inn (no old data)

1. Open the app. The first screen asks you to **create the owner account** (username + password of 8 or more characters). This is the admin account; keep the password safe.
2. Go to **Admin** and fill in:
   - **Settings**: inn name ("Victoria's Travellers Inn") and the remittance email (see step 3).
   - **Rates**, **Rooms**, **Add-ons**, **Menu**: check the prices and rooms.
   - **Users**: add a staff account for each front-desk person.

### 2b. Moving from the old PC (keep all guests, stays and money records)

1. On the **old PC**: sign in as admin, go to **Admin → Backups → Back up now…** and save the file to a USB drive.
2. On the **new PC**: open the app and create any owner account (it is only temporary).
3. Go to **Admin → Backups → Restore from backup…** and pick the file from the USB drive. The app restarts.
4. Sign in with the usernames and passwords **from the old PC**. Everything (rooms, rates, users, settings, history) is now the same as on the old PC.
5. Re-type the Gmail app password in **Admin → Settings → Remittance email** if emails do not send.

Stop using the app on the old PC after the backup, or the two PCs will have different records.

### 3. Remittance email (optional)

Remittance slips are emailed to the owner as a PDF from a Gmail account:

1. On the Gmail account that will send the slips, turn on **2-Step Verification**, then create an **App password**
   (Google Account → Security → 2-Step Verification → App passwords).
2. In the app: **Admin → Settings → Remittance email**: enter the owner's email, the Gmail address and the app password.
3. If the PC is offline, unsent emails are retried every hour.

### Where the data lives

- All data is in `%APPDATA%\inn-desk\inn.db` on that PC (paste `%APPDATA%\inn-desk` into the File Explorer address bar to open it).
- A backup is saved automatically once a day in `%APPDATA%\inn-desk\backups` (the last 30 are kept). These are on the same PC, so also use **Back up now…** to a USB drive regularly.
- Uninstalling or updating the app does **not** delete the data.

### Updating to a new version

Close VTI Inn Desk, then run the new installer. Data and settings are kept.

## For developers

Needs Node.js (LTS) and Git.

```bash
git clone https://github.com/AngeloDesu/vti-inn.git
cd vti-inn
npm install
npm run dev        # run the app with live reload
npm test           # run the tests
```

### Build the installer

```bash
npm run build:win -- --config.directories.output=release
```

The installer is written to `release\inn-desk-1.0.0-setup.exe`.
