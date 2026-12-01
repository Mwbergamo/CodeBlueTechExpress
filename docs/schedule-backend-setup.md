# Schedule Manager backend: one-time setup

What this is: a small PHP service in `api/` that stores visit requests, lets staff
confirm, deny, ask or reschedule them in `/manage/`, and sends the customer emails
through Microsoft 365. It deploys with the site (`.cpanel.yml` copies `api/`).
Until the steps below are done it answers "not set up yet", the booking form tells
customers to call, and nothing is stored.

## What lives where

| Thing | Location | Public? |
|---|---|---|
| Code | `public_html/api/` (from this repo) | Endpoints only |
| Secrets | `~/te-private/config.php` | No, outside `public_html` |
| Data | `~/te-private/data/schedule.sqlite` | No, outside `public_html` |

`~` is the account home folder (`/home1/dxgtdzmy`), the folder that contains `public_html`.

## 1. Check the host

In cPanel, MultiPHP Manager: use PHP 8.1 or newer. In MultiPHP INI Editor or
"Select PHP Version", make sure the `pdo_sqlite` and `curl` extensions are on.

## 2. Register the app in Microsoft Entra

Entra admin center (entra.microsoft.com) > App registrations > New registration.

1. Name: `CodeBlue Tech Express Schedule Manager`. Supported account types: this
   organization only (single tenant).
2. Redirect URI, platform Web: `https://codebluetechexpress.com/api/auth/callback.php`
3. On the Overview page, copy the **Directory (tenant) ID** and **Application (client) ID**.
4. Certificates & secrets > New client secret. Copy the **Value** now (it is shown once).
   Put the expiry date in a calendar; sign-in and email stop working when it expires.
5. API permissions > Add a permission > Microsoft Graph > **Application permissions** >
   `Mail.Send`. Then "Grant admin consent". (`openid`, `profile`, `email` are already there.)

## 3. Limit what the app can mail as

`Mail.Send` as an application can send as ANY mailbox unless you restrict it. Have
your Microsoft 365 / Exchange admin limit this app to the one sender mailbox
(Exchange Online "application access policy", or RBAC for Applications). Do this
before going live.

## 4. Create the config file

In cPanel File Manager, open the home folder (not `public_html`), create a folder
`te-private`, and inside it create `config.php` using `docs/te-private-config.sample.php`
as the template. Fill in the IDs, the secret, the sender mailbox and the staff list.
Set `config.php` permissions to 600.

## 5. Deploy and test

1. Push, then in cPanel Git Version Control: Update from Remote, Deploy HEAD Commit.
2. Open `https://codebluetechexpress.com/manage/` and press **Sign in with Microsoft**.
   You should land on the console showing a **LIVE** badge.
3. In a private window, book a time on the In-Store page. The request should appear in
   the console within a minute, and `notify_to` should get an email.
4. Confirm it. The customer (use your own address) should get the email, and it should
   be in the sender mailbox's Sent Items.

## Behaviour worth knowing

- A decision is saved only after Microsoft 365 accepts the email. If mail fails, the
  console shows the error and nothing changes.
- The public calendar shows an hour as taken when its seats (default 2, set per day in
  the Capacity tab) are filled by pending, asked or confirmed requests.
- Customers can only request; staff decide. The recipient of every email is the address
  on the request, never one typed into the console.
- Backups: copy `~/te-private/data/schedule.sqlite` (cPanel Backup includes it).

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| "The scheduling service is not set up yet" | `~/te-private/config.php` missing or not valid PHP |
| Sign-in page says "could not be verified" | Wrong tenant or client ID in `config.php` |
| Sign-in says "not on the list" | Add the address to `staff_emails` (lowercase) |
| "Microsoft 365 refused the email (403)" | Admin consent not granted, or the access policy excludes the sender mailbox |
| "Microsoft sign-in for mail failed" | Wrong or expired client secret |

## Inventory and pickup holds

The same service also runs the store inventory (Inventory tab in `/manage/`):

- Staff add items (name, MFG part number, category, description, price, quantity, up to 5
  photos) and choose whether each shows on the website. Nothing to configure beyond the
  steps above; the tables are created automatically in the same database.
- Photos are shrunk in the browser (about 1000 px) and stored in the database, so the
  nightly backup of `schedule.sqlite` covers them. They are served from `/api/photo.php`.
  Photos of items hidden from the website are only visible to signed-in staff.
- The public store page reads `/api/inventory.php`. Its quantity is on hand minus active
  holds, so a held item is not offered twice.
- A customer places a hold with first and last name, email, phone and address
  (`/api/hold.php`). It lasts 48 hours, up to 3 of one item, and up to 2 active holds per
  email address. They get a confirmation email and `notify_to` gets a notice, both through
  Microsoft 365. Staff mark a hold **Picked up** (stock goes down) or **Release** (customer
  is emailed, stock goes back on the website). An expired hold stops counting by itself.
- Optional limits in `config.php`: `hold_limit_per_visitor` (default 5 per hour) and
  `hold_limit_total` (default 60 per hour).

## Technicians and ConnectWise dispatch (seats)

In the console, Capacity > Technicians on Express > Choose technicians lists the active ConnectWise members. Tick the people who take Express visits and save.

- An hour is open to the public while at least one selected technician has nothing on their ConnectWise schedule for that hour (any board, project or activity, the same calendar the Dispatch portal shows). Seats = free technicians, less requests still waiting for a decision.
- Confirming a request asks which free technician takes the visit. Express then creates a schedule entry (type Service Ticket, one hour) for that technician on the request's ticket, so it shows on their Dispatch page, and the hour counts as busy from then on.
- Rescheduling a confirmed visit moves that same entry and requires the same technician to be free at the new time. "Finished" early shortens the entry and marks it done, which reopens the seat.
- A day can still be closed by hand (Close day) for holidays; this overrides free technicians. With nobody selected, the older manual technicians-per-day numbers apply.
- ConnectWise calendars are read at most every 90 seconds (`'busy_seconds'` in the `cw` block changes this). If ConnectWise cannot be reached, the last calendars read are used, and a warning shows on the Capacity tab.
- The ConnectWise API member needs read/write on Schedule > Schedule Entries (and read on System > Members).
- Not covered: working hours or holiday calendars set on a member, and time off that is not stored as a schedule entry. Those only count as busy if they appear as entries on the member's schedule.

## Tests

`python3 tests/run_tests.py` starts the API with a mock Microsoft server and checks
booking rules, capacity, staff actions, email handling and sign-in hardening.
Needs `php` with `curl` and `pdo_sqlite`.

## Rate sheets (Schedule Manager > Rate sheets)

Staff send a customer a rate sheet from the console. "Sent by" defaults to **Walk-in**, so no sales rep has to be selected; the customer is emailed the link (or, with "Customer is at the counter", the form opens on the device). The customer reviews the rate, fills in their details, accepts the terms and signs. There is no payment-on-file step.

A successful signature creates the **company** (status Active, checked after creation and corrected if ConnectWise changed it) and the **contact** in ConnectWise, then emails express@ and, if the customer asked, sends them a copy. If ConnectWise refuses, the customer still sees success, the sheet shows "ConnectWise needs a retry" in the console, and the team gets an ACTION NEEDED email. Retry never makes a second company.

ConnectWise needs read/write on Company > Companies, Contacts and Company Status (read), plus Territories (read). Optional `config.php` keys: `rs_reps` (sender names), `rs_rates` (`['Warsaw'=>173.25,'Richmond'=>180]`), `rs_territory_id` (default 45), `rs_territories`, `rs_team_member` (default 202), `rs_terms_field_id` (default 34, set 0 to skip), `site_base`.

Deploy: add `rate-sheet` to the folders copied in `.cpanel.yml`. The older `/ratesheet/` folder is not used by this feature.

## Approving a visit request: company first, then ticket

A new visit request creates **nothing** in ConnectWise. The optional `notify_to` list in `config.php` gets an email about each new request (default: nobody).

**Approve** in the console opens a two-step window:

1. **Customer.** Name, contact, phone, email and address are pre-filled from the request and editable. "Create company in ConnectWise" makes the company (named for the customer, status Active, Warsaw territory, same defaults as rate sheets) and the contact. Someone with an account already (an earlier visit or a signed rate sheet with the same email) is reused, never duplicated.
2. **Ticket.** The summary and details (when, name, phone, email, address, what they need) are pre-filled and editable, with the technician and the customer email. "Create ticket and confirm" creates the service ticket on the Express board under that company and contact, saves it, and emails the customer. ConnectWise handles it from there.

If ConnectWise refuses either step, nothing else changes and the request stays pending; retry is safe and never makes a second company or ticket. Deny and reschedule never touch ConnectWise before approval. The `company` key in the `cw` block is no longer used for tickets. The ticket summary always keeps the phrase "Express Scheduling Request" so the board sync can find it.
