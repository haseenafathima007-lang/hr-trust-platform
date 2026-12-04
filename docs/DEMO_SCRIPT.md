# Demo Script

Target length: 3 minutes. Practise it until it runs in 2 minutes 45 seconds.

## Demo organization

Fictional company: **Nimbus Retail Pvt Ltd**: 26 employees before the demo (a head office and 3 stores), 128 after importing the demo files. All data is fake.

| Login | Role | Name |
| --- | --- | --- |
| `admin@example.com` | admin | Asha Admin |
| `hr@example.com` | hr | Hari HR |
| `payroll@example.com` | payroll | Pooja Payroll |
| `manager@example.com` | manager | Manoj Manager (8 reports; on leave this week, delegated to Nimbus Demo 006) |
| `employee@example.com` | employee | Esha Employee (reports to Manoj) |

Password for all: value of `DEMO_PASSWORD` in `.env.local`.

## Demo files (in `tests/fixtures/demo/`)

| File | Contents | Planted problems |
| --- | --- | --- |
| `head_office_master.xlsx` | 50 employees with bank account and IFSC, title rows above the header | Baseline |
| `store_staff_2024.csv` | 45 rows, different headers (`Staff Name`, `Mob No`, `Joining Date`, `Salary Account`) | 18 people also in the master, with name variants and 4 changed phones |
| `payroll_bank_details.xlsx` | 40 rows | 1 person with 2 conflicting bank accounts, 1 bank account shared by two people (Sanjay Iyer and Farhan Kulkarni) |
| `joining_form_scan.png` | 1 scanned joining form | Goes to review as low confidence |

Batch summary (measured on `pnpm demo:reset`, checked by `tests/e2e/demo.spec.ts`): **136 rows read, 102 employees created, 28 auto-linked to existing records, 6 sent to review, 1 row with errors**. Every imported person has bank details (regenerate with `pnpm fixtures:make`).

## Before the demo

1. `pnpm demo:reset` (about 30 s). It rebuilds the database, seeds Nimbus Retail, sets the org freshness score to about 60, puts Manoj on leave this week with his approvals delegated to Nimbus Demo 006, leaves one request waiting 30 hours with that delegate, clears the outbox, warms up OCR, and prints the logins and the numbers below.
2. Set `DEMO_MODE=true` in `.env.local` for the hidden HR page `/demo`: **Run jobs now**, **Fast-forward approvals 48 h** (then run jobs to see an escalation) and **Open outbox**.
3. On the projector, open the app with `?present=1` (larger text, development-only UI hidden; `?present=0` to undo).
4. Run `pnpm dev` (the **Outbox** menu item and `/dev/outbox` exist only outside production builds, ADR-008). HR and admins see every message there; everyone else sees only their own.

## Venue setup (checklist)

- **Phone opens the approval link:** links use `NEXT_PUBLIC_APP_URL`. Set it to the laptop's address on the shared network (for example `http://192.168.1.20:3000`), restart `pnpm dev`, and open that address on the phone once. Venue Wi-Fi often isolates devices: use the phone's hotspot and join the laptop to it.
- **Offline:** with `LLM_PROVIDER=mock`, the app needs no internet. Run `pnpm demo:reset` once with network beforehand (it caches the OCR language file), then test with Wi-Fi off.
- **Projector:** open the app once with `?present=1` (larger text, stays on for the tab); `?present=0` turns it off. **Demo controls** is hidden in present mode; the **Outbox** menu item stays.
- **Every step is a click:** `tests/e2e/demo.spec.ts` reaches each step through the menu, and `pnpm test:demo` runs it three times in a row (about 50 s each by machine; the spoken demo is the 3:00 budget).

## Planted payroll-input problems

The seed plants three stories; importing the demo files adds a fourth. After the import, the pre-payroll check (as Pooja Payroll, `/payroll`) shows **4 critical issues (6 flags)** and export is blocked:

| Story | Flag(s) | Who |
| --- | --- | --- |
| Unrecorded absence | `ABSENT_NO_LEAVE` (critical) | Esha Employee, absent the first two working days of the month with no leave |
| Joiner with no bank account | `MISSING_BANK` (critical) and `JOINER_NO_DOCS` (warning) | Jaya Joiner (DEMO-026), joined this month, no bank, IFSC or PAN |
| Shared bank account | `DUPLICATE_BANK` (critical, 2 flags, counted as 1 issue) | Nimbus Demo 011 and Nimbus Demo 012 |
| Shared bank account from the import | `DUPLICATE_BANK` (critical, 2 flags, 1 issue) | Sanjay Iyer and Farhan Kulkarni (`payroll_bank_details.xlsx`) |

Also expected: `PAY_OUTLIER` (warning) for Nimbus Demo 008, whose approved salary rises 40% this month, and `STALE_BANK` warnings from the seeded verification dates. Without the import, the check shows 3 critical issues.

Optional extra story: run the seed with `SEED_PLANT_SALARY_ISSUE=true` (for example `SEED_PLANT_SALARY_ISSUE=true pnpm demo:reset`) to leave that +40% change unapproved, which adds `UNAPPROVED_SALARY_CHANGE` (critical).

## Script

| Time | Screen | Say | Show |
| --- | --- | --- | --- |
| 0:00 | Title slide | "SMEs don't run HR on spreadsheets because they love them. They stay because migrating the mess is too painful. We start with the mess." | |
| 0:15 | Imports (as HR) | "Here are three real-looking HR files that disagree with each other, plus a scanned form." | Imports → New import, add the 4 files, Upload and continue |
| 0:30 | Mapping | "AI proposes the column mapping. It saw only the headers and masked samples, never real data." | Confirm mapping |
| 0:45 | Batch summary | "136 rows: 102 new people, 28 matched to records we already had, and only 6 need a human." | Summary numbers |
| 1:00 | Review queue | "Each value shows where it came from. HR picks, and every merge can be undone." | Open a store_staff_2024.csv item, keep the incoming phone, Link and save choices |
| 1:15 | Employee phone view (Esha) | "Esha requests leave from her phone." | Leave: Casual leave, 2 working days, Submit request |
| 1:25 | Outbox | "Her manager is on leave, so it went to his delegate, with a one-tap link." | Click **Outbox** in the menu (as Hari HR), Open link for Nimbus Demo 006 on the phone, Approve with no login |
| 1:45 | Payroll check (Pooja) | "Before payroll, we check the inputs." | Run pre-payroll check: 4 critical issues block export |
| 2:05 | Flags | "Unrecorded absence, a joiner with no bank account, and two pairs of people sharing an account, one of them straight from the file we just imported. Export is blocked until they're fixed." | Click a flag's Fix link |
| 2:20 | Manager tries salary | "Manoj tries to see a teammate's salary." | As Manoj: Employees → Esha Employee → Salary "Not available to your role" → **Try to view**, give a reason → "Blocked: your role can't see…" |
| 2:30 | Esha's Who viewed my data | "And Esha can see that attempt. No spreadsheet can do that." | As Esha: **Privacy** → **Denied**: "Blocked" row with Manoj's name |
| 2:40 | Dashboard (Hari HR, /home) | "Freshness score, approval time, errors caught, all measured live." | Tiles: headcount 128, freshness, pending approvals, median approval time, review items, last payroll check, unauthorized views blocked |
| 2:50 | Close | "From chaos to a record you can trust, in minutes." | |

## Backup plan

- Run with `LLM_PROVIDER=mock` if the network fails. Mapping and reports still work.
- Keep a screen recording of the full demo on the laptop desktop.
- Run `pnpm demo:reset` before the demo so counts match the script. `tests/e2e/demo.spec.ts` runs this whole script; `pnpm test:demo` proves it three times in a row.

## Questions judges will ask

| Question | Answer |
| --- | --- |
| Why not Keka, Zoho People or greytHR? | They assume clean data and email-first users. We fix migration and reach frontline staff by link. We can also export into them. |
| Do you send employee data to the AI? | No. The mapper sees headers and masked samples. Reports see only the schema. |
| What if the AI merges the wrong people? | It can't on its own below 0.92 confidence. Everything else is human-reviewed, and every merge is reversible. |
| Do you calculate payroll? | No, by design. We validate inputs and export them, which avoids statutory liability. |
| How do you stop a manager seeing salaries? | Postgres row-level security plus encryption. The UI isn't the control. |
| Business model? | Per employee per month SaaS, priced for SMEs, with a free migration as the hook. |
