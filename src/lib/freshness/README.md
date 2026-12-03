# freshness

Freshness scoring and nudge selection (FRS-1 to FRS-3). Pure functions in `score.ts`
(`fieldFreshness`, `recordScore`, `orgScore`, `selectNudges`) and masked display formats in
`mask.ts`. The nudge job is `src/jobs/freshness.ts`; links are issued by `src/lib/actions`.
