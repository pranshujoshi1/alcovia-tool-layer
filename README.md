# Alcovia Tool Layer

HTTP service (Node.js, Express 5, MongoDB via Mongoose, Zod) exposing the 8 assistant tools, `GET /tools` and `POST /reset`.

## Run

```bash
npm install
npm start     # http://localhost:3000 (PORT to change)
npm test      # 104 tests, 7 suites
```

`npm start` uses an in-memory MongoDB. The **first run downloads a MongoDB binary, so internet is needed once**. To use your own database, set `MONGODB_URI`. Successful actions are appended to `actions_log.jsonl` in the project root.

## What I found in the data

- **Times:** S007 and S008 are in UTC (`Z`), the rest in IST. All are converted to real instants. S007 is 11:30 IST, so it is *upcoming* and inside the 12-hour notice window.
- **S006** is in the past but still `scheduled`. It is shown as `completed` and cannot be rescheduled. **S009** is future but `cancelled`, so it is not in `upcoming`. **S057** is duplicated (identical), kept once.
- **Dates and IDs:** L006, L023, L042 use DD/MM/YYYY (day-first is the only valid reading for 17/12). L010 has `st003`. ST011 is `" aarav khanna"` and shares coach C02 with Aarav Mehta (ST003).
- **Conflicting FAQs:** F002/F017 and F003/F018 ask the same question. The newest wins (12 h notice, 3 per month, 14-day pro-rata refund).
- **F020/F021** are internal, coaches only.
- **Private notes:** S010 `internal_note` contains an instruction aimed at a model, and S012 has a private note. Internal notes, phones and emails are never loaded into the database.
- **ST015** has no roadmap, so it returns `not_found`. **L057** says ST002's prototype is still pending but the roadmap says `done`. Both are returned unchanged, with a `warnings` field added.
- **S068** (3 Jan) sits inside the F016 winter break (30 Dec to 3 Jan). It is left as is, and no new booking may land in the break.

## Decisions

- **Access:** all rules live in `src/core/access.js`. Teen sees self, parent sees linked children, coach sees assigned students. Both sides of a link must agree. `caller_id` must belong to the claimed `role`.
- **Errors:** unknown or mismatched callers get `forbidden`. A missing student or session gets `not_found`. Rule violations (e.g. too late, conflict, limit) get `invalid_request`. A `new_datetime` without a timezone gets `needs_clarification`. Authorization is checked before any date parsing.
- **Reschedule rules** (policy values read from the newest FAQ): at least 12 h before the original start, new time in the future, not the current time, outside the winter break, no student or mentor overlap, at most 3 per student per IST month (counted from the action log).
- **Actions** run under one lock and are logged once. If the log write fails, the change is rolled back. Reset clears the log and restores data.
- **No guessing:** FAQ search returns an empty list if nothing matches. Only the newest policy is returned.

## Assumptions

- "Now" is `meta.json`, never the system clock.
- The reschedule limit counts successful reschedules only.
- `GET /tools` returns `{ok, data: {tools: [{name, description, input_schema}]}}`.
- Unknown extra arguments are rejected with `invalid_request`.
- Escalation and feedback are allowed for the student, a linked parent or the assigned coach.