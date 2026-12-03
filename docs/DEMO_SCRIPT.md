# Demo Script

Target length: 3 minutes. Practise it until it runs in 2 minutes 45 seconds.

## Demo organization

Fictional company: **Nimbus Retail Pvt Ltd**, 120 employees across 3 stores and a head office. All data is fake.

| Login | Role | Name |
| --- | --- | --- |
| `admin@example.com` | admin | Asha Admin |
| `hr@example.com` | hr | Hari HR |
| `payroll@example.com` | payroll | Pooja Payroll |
| `manager@example.com` | manager | Manoj Manager (8 reports) |
| `employee@example.com` | employee | Esha Employee (reports to Manoj) |

Password for all: value of `DEMO_PASSWORD` in `.env.local`.

## Demo files (in `tests/fixtures/demo/`)

| File | Contents | Planted problems |
| --- | --- | --- |
| `head_office_master.xlsx` | 50 employees, clean-ish | Baseline |
| `store_staff_2024.csv` | 45 rows, different headers (`Emp Name`, `Mob No`, `DOJ`) | 18 people also in the master, with name variants and a few changed phones |
| `payroll_bank_details.xlsx` | 40 rows | 2 conflicting bank accounts, 1 duplicate bank account shared by two people |
| `joining_form_scan.png` | 1 scanned joining form | Goes to review as low confidence |

Expected batch summary (tune fixtures until these hold): about 136 rows read, about 101 golden records, about 6 items in review.

## Planted payroll-input problems (Phase 5)

`pnpm db:reset` seeds attendance for the current month (to today), three months of approved salary history, and these problems, so the pre-payroll check (as Pooja Payroll, `/payroll`) shows **3 critical issues** and export is blocked:

| Story | Flag(s) | Who |
| --- | --- | --- |
| Unrecorded absence | `ABSENT_NO_LEAVE` (critical) | Esha Employee, absent the first two working days of the month with no leave |
| Joiner with no bank account | `MISSING_BANK` (critical) and `JOINER_NO_DOCS` (warning) | Jaya Joiner (DEMO-026), joined this month, no bank, IFSC or PAN |
| Shared bank account | `DUPLICATE_BANK` (critical, 2 flags, counted as 1 issue) | Nimbus Demo 011 and Nimbus Demo 012 |

Also expected: `PAY_OUTLIER` (warning) for Nimbus Demo 008, whose approved salary rises 40% this month, and `STALE_BANK` warnings from the seeded verification dates.

Optional 4th story: run the seed with `SEED_PLANT_SALARY_ISSUE=true` (for example `SEED_PLANT_SALARY_ISSUE=true pnpm db:reset`) to leave that +40% change unapproved, which adds `UNAPPROVED_SALARY_CHANGE` (critical). Default is `false`, so the script's "3 critical flags" holds.

Run the payroll part right after `pnpm db:reset`: importing the demo files adds about 100 employees without bank details, which adds `MISSING_BANK` flags.

## Script

| Time | Screen | Say | Show |
| --- | --- | --- | --- |
| 0:00 | Title slide | "SMEs don't run HR on spreadsheets because they love them. They stay because migrating the mess is too painful. We start with the mess." | |
| 0:15 | Imports (as HR) | "Here are three real-looking HR files that disagree with each other, plus a scanned form." | Drag in 4 files |
| 0:30 | Mapping | "AI proposes the column mapping. It saw only the headers and masked samples, never real data." | Confirm mapping |
| 0:45 | Batch summary | "136 rows became 101 people. 6 real conflicts need a human." | Summary numbers |
| 1:00 | Review queue | "Each value shows where it came from. HR picks, and every merge can be undone." | Resolve one item |
| 1:15 | Employee phone view (Esha) | "Esha requests leave from her phone." | Submit 2-day leave |
| 1:25 | Outbox | "Her manager is on leave, so it went to his delegate, with a one-tap link." | Tap Approve link, no login |
| 1:45 | Payroll check (Pooja) | "Before payroll, we check the inputs." | Run check: 3 critical issues (4 flags) |
| 2:05 | Flags | "Unrecorded absence, a joiner with no bank account, two people sharing one account. Export is blocked until they're fixed." | Click a flag's fix link |
| 2:20 | Manager tries salary | "Manoj tries to see a teammate's salary." | 403 message (a profile outside his team is "not found") |
| 2:30 | Esha's Who viewed my data | "And Esha can see that attempt. No spreadsheet can do that." | `/privacy`, filter Denied: "Blocked" row with Manoj's name |
| 2:40 | Dashboard | "Freshness score, approval time, errors caught, all measured live." | Metrics |
| 2:50 | Close | "From chaos to a record you can trust, in minutes." | |

## Backup plan

- Run with `LLM_PROVIDER=mock` if the network fails. Mapping and reports still work.
- Keep a screen recording of the full demo on the laptop desktop.
- Run `pnpm db:reset` before the demo so counts match the script.

## Questions judges will ask

| Question | Answer |
| --- | --- |
| Why not Keka, Zoho People or greytHR? | They assume clean data and email-first users. We fix migration and reach frontline staff by link. We can also export into them. |
| Do you send employee data to the AI? | No. The mapper sees headers and masked samples. Reports see only the schema. |
| What if the AI merges the wrong people? | It can't on its own below 0.92 confidence. Everything else is human-reviewed, and every merge is reversible. |
| Do you calculate payroll? | No, by design. We validate inputs and export them, which avoids statutory liability. |
| How do you stop a manager seeing salaries? | Postgres row-level security plus encryption. The UI isn't the control. |
| Business model? | Per employee per month SaaS, priced for SMEs, with a free migration as the hook. |
