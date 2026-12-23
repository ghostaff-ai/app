# The company runs between your answers: agents always have work, and people are asked little

**Priority:** high — Álvaro (2026-12-22): Ghostaff's long-term vision is running a company on its own, and what stops it is a person's time to review, not the AI credit
**Gate:** none
**Next:** on Monday 2027-01-25, after four whole weeks of Ghostaff with all three slices, run the reading below for Ghostaff, and tell the founders whether Órdago is next (decision 4: on their word)

Álvaro, 2026-12-22: «the bottleneck here is my own cognitive capacity and my time that I can spend reviewing things», and
«a good way to spend credits is also by doing autonomous progress. But not every progress could be autonomous because
sometimes it is needed my word». He is trying it by hand that week, with Claude Code sessions; this plan is that effort
as a part of Ghostaff, for any organisation.

## What we saw (beta, 16 to 22 December)

- **An agent can run for a week with nothing to do, and nobody is told why.** Ghostaff's Desarrollo ran 20 times on its
  timetable and pushed code once; its register said «Candidatas: 0» night after night. Five plans it could have built
  sat in `docs/plans/ideas/`, two of them saying they waited only for a rule nobody had written. One sentence from a
  founder freed all five.
- **The same job with work in its queue is worth its credit.** Órdago's Desarrollo ran 16 times and pushed code in 12.
- **More turns would not have helped either one.** One lacked approved work; the other lost its whole last night to a
  busy CI. What was missing was named in the runs, in words, and no part of Ghostaff read it.

## What exists already

- How much an agent decides alone, by kind: asks, veto, alone, one step earned per ten plain OKs
  ([approvals-and-autonomy.md](../../decisions/approvals-and-autonomy.md)).
- Dirección's daily and weekly reviews: failures, turns held back and why, credit used against runs that left something
  (`apps/engine/src/teamReview.ts`), at most two proposals a week.
- Extra runs from spare credit ([spare-credit-loop.md](../ongoing/spare-credit-loop.md)), whose own conclusion is that
  «work to choose from matters more than pacing».

## What is missing

1. **Why a run found nothing**, as data: no approved work, waiting for a person, waiting for something outside, or truly
   done. Today it is a sentence in the agent's register.
2. **The rule that would free the most work.** When several things wait for the same kind of yes, a person should be
   asked once for the rule, not once for each thing.
3. **A limit on what people are asked.** Nothing orders questions by how much work each frees, or holds the rest back.

## Decisions (Álvaro, 2026-12-22: «go ahead», all four picks)

1. **What does Dirección do about an agent with nothing to take?** (a) tells you; (b) proposes work for it from what the
   organisation already wrote down, as one decision; (c) gives it the work. **Pick: b.** You keep the word on what gets
   done, in one tap.
2. **May Dirección propose a standing rule?** For example «faults with a test are fixed without asking», with the list of
   what it frees today. **Pick: yes, always as a decision an owner signs**, never for money, people outside, privacy,
   publishing, or how something looks (Álvaro, 2026-12-22: style «is where I see more errors on the agents»).
3. **How many questions a day?** **Pick: five per person, those that free the most work first; the rest wait a day.** One
   that is urgent or has a date always goes through. Each person can change the number.
4. **Which organisation first?** **Pick: Ghostaff, then Órdago**, for four weeks each, before any customer.

## Slices

1. **Built 2026-12-22.** A run says why it found nothing (missing item 1); the weekly review reads it and names a starved agent. How it works: [architecture.md](../../architecture.md), «Why a run found nothing». Chosen while building:
   - The reason is one of four words and never a sentence, so it cannot carry what the agent read in a private chat.
   - Only the agent's own runs are asked, its timetable's and the extra ones: a person's run always has work.
   - An agent is named when at least two of its own runs in the week, and at least half, found nothing for a reason other than all being done. An agent that runs once a week is therefore never named.
   - All of this plan is behind `organizations.runs_between_answers`, on for Ghostaff alone (decision 4). Órdago's is a founder's word away: one `PATCH` of that column.
2. **Built 2026-12-22.** Dirección proposes work, or the rule that frees it (decisions 1 and 2), inside its limit of two proposals a week. How it works: [architecture.md](../../architecture.md), «Work for an agent left without it»; why the rules are a closed list: [approvals-and-autonomy.md](../../decisions/approvals-and-autonomy.md), «A standing rule an owner signs». Chosen while building:
   - The engine starts approved work itself: in the turn an answer wakes, Dirección has no way to hand work to another agent.
   - Only the record can be quoted. A plan in a code repository reaches a proposal once the agent has written it in its own folder, which a run that found no approved work is now told to do.
3. **Built 2026-12-22.** The daily limit and the order by work freed (decision 3). How it works: [architecture.md](../../architecture.md), «A few questions a day». Chosen while building:
   - A question that waits is held as «Más tarde» holds one, so no screen changes and «Verlas ahora» still shows them all.
   - Five new ones a day. One already asked is never hidden again, and one left unanswered takes no room from the next day's.
   - Work freed is counted from the runs, not from what an agent says of its own question.
   - Urgent is told by a date, since a decision has no other mark for it. An agent that dated everything would get round the limit: `beside` in the reading below shows it.
   - Only decisions are held. Ghostaff's agents have asked in their chats' text so far (7 «te necesita» and no decision from 8 to 22 December), so its limit will rarely be felt until they ask with cards.

## Waiting for a founder

Each is about how the app reads or looks, so nothing was built:

1. **Where each person changes their number of questions.** Pick: in Empresa › Notificaciones, under the daily summary's hour, a row «Preguntas al día» with the number. Today Dirección changes it when asked.
2. **What Decisiones says when it is the limit that holds some.** It says «Dejaste 3 para más tarde. Vuelven mañana por la mañana.», which is not true of those. Pick: «3 más esperan a mañana por la mañana.» for both.
3. **Where an owner sees and ends the rules they signed.** Pick: in the agent's settings, with how much it decides alone. Today Dirección tells and ends them when asked.
4. **What a member who may not sign sees on a rule's card.** Today the buttons, and then «No tienes permiso para hacer esto.». Pick: no buttons, and «La firma un propietario».

## How we know it works

Per organisation and week, read from the beta: runs that left something out of all runs; questions asked per person; and
work landed per answer a person gave. The last should rise while the second does not. If agents hit the first by leaving
work nobody uses, as the extra runs did in November, the measure is wrong and this stops.

`bash scripts/company-runs-weeks.sh beta <organisation id> 2026-12-07` reads it, one line per week; its header says what each
column counts. The starting point, read on 2026-12-22 (that week has only its first two days; code pushed was not recorded
until 2026-12-17, so it is short before that):

| | Week from | Own runs | Left something | Pushed code | Asked | Cards answered | Messages to agents | Code per reply |
|---|---|---|---|---|---|---|---|---|
| Ghostaff | 7 Dec | 22 | 8 (36%) | not recorded | 0 | 0 | 5 | |
| | 14 Dec | 22 | 1 (5%) | 2 | 4 | 0 | 6 | 0.33 |
| | 21 Dec | 7 | 2 (29%) | 1 | 3 | 0 | 0 | |
| Órdago | 7 Dec | 166 | 49 (30%) | not recorded | 8 | 3 | 9 | |
| | 14 Dec | 308 | 61 (20%) | 12 | 22 | 84 | 29 | 0.11 |
| | 21 Dec | 57 | 12 (21%) | 5 | 7 | 26 | 5 | 0.16 |

Ghostaff's numbers are small: one run more or less moves its week a lot, so read the four weeks together, not one by one.
