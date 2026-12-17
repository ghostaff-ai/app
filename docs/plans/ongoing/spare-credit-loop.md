# Spend the subscriptions' spare credit on work worth doing, and learn from it each week

**Priority:** high — Álvaro (2026-12-17): credit expires unused some weeks, and what extra runs did was mostly findings nobody used
**Gate:** none
**Next:** after two whole weeks of `ai_limit_readings` on the beta (from 2027-01-04), run the comparison below again on them, and read what Dirección's weekly review said of the credit; then keep or change SPARE's numbers and retire this plan

Follows «Spare credit» in [ordago-agents-in-ghostaff.md](ordago-agents-in-ghostaff.md) (Álvaro, 2026-12-07). How it works now is in [architecture.md](../../architecture.md), «Spare credit».

## What we found (beta, 26 November to 16 December)

- 107 extra runs used about $145 of $381 at list price. Producto's 87 left 86 findings, and 14 of them told people anything: a file added to the record counted as work, so nothing stopped it.
- One subscription lost about 40% of a week and another about 23%, while a third ran out. Extra runs looked only at the one the owner's order would use, and not at all at one whose last reading was over 6 hours old, which is just the one nobody is using.

## Decisions (Álvaro, 2026-12-17: «go»)

1. No agent of its own for this: the engine paces, and Dirección's weekly review reads the result and proposes who gets extra runs.
2. Every reading of a week is kept, with what each agent used and whether it left something.
3. Every connected subscription counts.
4. Extra runs take approved work first, then bugs and missing tests, then a proposal, then a question worth answering. Three in a row that change nothing stop that agent until the next week.
5. With no good work left, the credit expires.

## The sweet spot: a rule, not a learned one

Álvaro asked whether reinforcement learning or a forecast could find it: running out on the last day is worse than losing some, but losing 30% is not wanted either.

- **There is too little to learn from.** One subscription gives one result a week; three gave about nine weeks so far. Learning a policy by trial would also mean running people out on purpose.
- **A forecast was tried** on three weeks of real readings: the reserve was the busiest stretch of the last week, or the 90th percentile. 6 to 12 hours ahead it was short by over 3 points 2–45% of the time, depending on the account and method; 48 hours ahead, 13–81%. Use was still growing, so the past said little.
- **Rules were then compared in 300 made-up weeks per case**, shuffling real days. Weeks run out only because of extra runs, and the week left unused on average, over three accounts, two speeds of extra runs and steady or uneven weeks:

| Rule | Ran out because of extra runs | Left unused |
|---|---|---|
| No extra runs | 0% | 1–34% |
| **10 points behind, stop at 85% (as it was)** | **1–14%** | **0–9%** |
| The same, up to 95% on the last day | 3–53% | 0–6% |
| A forecast reserve plus 5 points | 2–31% | 0–7% |

So the rule stays as it was, and the last-day rise to 95%, proposed and approved before this comparison, is not built: it saves a few points and runs people out far more often. The credit was lost because extra runs did not start, not because the rule stopped them. The made-up weeks come from 6 to 15 days per account and a week's days are not really independent: read them as a ranking, not as odds.

## Later

- A forecast earns its place once it beats the rule on kept readings (`ai_limit_readings`), and only then.
- Work to choose from matters more than pacing: an agent with no approved plan falls to proposals and questions.
