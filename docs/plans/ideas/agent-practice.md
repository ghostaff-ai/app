# Practice: an agent rehearses its job with a person before doing it for real

**Priority:** high — Jaime (2026-12-23): «esto es muy importante», though not to be built now
**Gate:** decision:whether an outside action can ever earn autonomy (open question 1), and Álvaro's view of the whole
**Next:** when Jaime reopens it, start from his real case (open question 4); then the other questions with Álvaro, and the first slice, with Orgánico

Jaime's idea (2026-12-23), from a voice note. **What he said** is his; **everything under «Proposal» is Claude's**, to be corrected.

## What he said

- **Iterating an agent with a person is key to the product.** In Órdago he reviewed the comments one by one, said yes, no or what he would have written, and the agent got better.
- **That works because a bad comment costs nothing.** A customer's invoice done wrong is another matter: they can't teach the agent by letting it fail for real.
- **So the customer needs a playground:** the agent does its real job (makes the invoice, makes the video) as a simulation, only to get a person's feedback, again and again until it does it well.
- **It ties to the levels:** at first the answers are worse and a person steps in; correction by correction the agent levels up, and with the level comes autonomy. The less a person has to step in, the better.

**Later the same day, on reading the first version:**

- **The playground is going to be key, because it lets experts train their own agents.** A person calls it up when they want and trains the agent «como si fuera un becario».
- **His own case is Órdago's organic marketing agent (Orgánico).** He has always had one of three complaints: he was left out of the loop, it couldn't make good content, or it didn't iterate enough.
- Practice bringing a level closer without giving it: «me parece bien».

## What exists

| Piece | Today | Missing for this |
|---|---|---|
| The Órdago loop he likes | Orgánico's tray «Comentarios»: «Bien así» / «Yo hubiera puesto…», which feeds its tone guide ([sede-and-trays.md](../ongoing/sede-and-trays.md)) | It is built for one agent and needs real comments |
| A correction is kept | It becomes a line in the agent's `lecciones.md`, read at every start ([learning-from-finished-work.md](../ongoing/learning-from-finished-work.md)) | Nobody checks that the agent then does it right |
| Autonomy is earned | Three levels per kind of thing; after 10 plain OKs in a row Dirección proposes the next, and an owner approves ([approvals-and-autonomy.md](../../decisions/approvals-and-autonomy.md)) | Ten real cases can take months in a small company |
| A trial | «Probar» on a draft agent: one turn, read tools only ([agent-builder.md](../ongoing/agent-builder.md), slice 3) | It says what it would do; it never makes the invoice, and it is for drafts only |
| Nothing goes out by mistake | A connector's write waits for «Aprobar» ([connectors.md](../ongoing/connectors.md)) | So practice is not what prevents the wrong invoice. It makes the agent good **sooner**, and on cases that haven't come up yet |

## Proposal

**Practice is a session a person calls up to train one agent on one kind of work, as they would an intern:** set it a task, look at what it brings, say what is wrong and why, and have it try again. The expert leads. There are two shapes, by the kind of work.

**Work of taste: rounds on one piece.** There is no right answer to compare with, only the expert's eye. Example, Orgánico and «guion de un reel»:

1. Jaime taps «Practicar» and sets the task, by voice if he likes: «un reel sobre el órdago a la grande».
2. Orgánico brings three different openings, not one finished piece.
3. He picks one and says why: «la segunda, pero el gancho llega tarde: la jugada en el primer segundo».
4. It does it again at once, and again, until he says «Así sí». He can also show it: rewrite a line himself, or bring a reel he likes.
5. At the end it says back what it learnt, in two or three lines. He corrects that too, and it is kept. The finished piece stays as an example of what good looks like.
6. Next time it starts from there, on a different subject. **Fewer rounds to «Así sí» is the progress**: «tres rondas; la primera vez, siete».

It answers his three complaints: he is in the loop by design, iterating is the session itself, and the content gets better because his judgement, with its why, is what is kept.

**Work with a right answer: a handful of cases.** Example, Finanzas and «emitir facturas»:

1. The person taps «Practicar» on the agent's page. Finanzas gets 5 cases: «Factura a Bar Pepe, 3 jornadas a 200 €, con retención».
2. It does the whole job and shows the finished invoice, marked «Práctica». Nothing is issued.
3. The person answers as in a decision: «Bien así», or what they would have done: «a los autónomos, retención del 7 % el primer año».
4. The correction becomes a lesson, and **the agent does that same case again on the spot**. Seeing it fixed is the reward, and the proof that it learnt.
5. At the end: «4 de 5 bien a la primera. La semana pasada, 2 de 5».

### How it holds together

- **The why is worth more than the yes.** A «no» teaches little; when the expert gives no reason, the agent asks for it in one short question.
- **One session can teach more than today's lessons hold.** They are 200 characters a line, 30 lines at most, and never keep an example. Taste needs finished pieces beside the rules, so the agent needs a place for its good examples.
- **The engine simulates, not the agent.** In practice, a tool that writes outside is replaced by one that records what would have been sent and returns a made-up result. An instruction («don't really send it») would fail some day; this is a lock. A tool with no simulated version is not offered.
- **Only the outside step is simulated.** The work itself is real: a PDF, a text, a script. Where making it costs money (a video), practice stops at the cheap step before (script, storyboard) unless the person asks for the whole thing.
- **Where cases come from,** best first:
  1. **The company's own past work:** invoices already issued, mails already answered. What the person really did is there to compare with.
  2. **Real work that arrives now,** done in the shadow: the person does it as always, and the agent shows what it would have done.
  3. **Invented cases,** written by Dirección from what it knows of the company, tricky ones included (a foreign customer, a missing tax number). The only source for a new company.
- **Corrected cases are kept as the agent's exam.** They run again when its instructions or its model change, so an improvement in one place doesn't break another unseen.
- **Practice stays apart from the real record:** never in `answers`, the accounts, the real counts or Dirección's reviews. Only the lessons cross over.
- **It never nags.** A session is short and starts because a person wants it. Dirección may suggest one when an agent is new or has just been corrected twice on the same thing.

### How it moves the level

This is where it meets [gamification.md](gamification.md): the level is earned autonomy (Jaime, 2026-11-15), so practice is how a person trains an agent on purpose instead of waiting for real work.

- **Practice and real work are counted and shown apart**, so nobody mistakes one for the other.
- **Practice brings the next level closer; real OKs give it** (Jaime agreed, 2026-12-23). For instance, a kind passed in practice needs 3 real OKs in a row instead of 10. The numbers are to be tuned.
- **What can't be undone asks for more.** Issuing an invoice, paying or sending to a customer never skips real OKs, however good the practice was.

## Alternatives weighed

- **Only real work with «Aprobar» (today).** Safe and already built, but slow to learn, and rare cases are first met for real.
- **A test company with fake data.** The most faithful, but a customer has to set it up and keep it, and most services offer no test account.
- **Practice inside the chat, with no session.** Cheaper, but nothing is counted, repeated or compared, so there is no progress to show.

## Open questions

1. **Can an outside action earn autonomy at all?** Today a connector's write always waits for «Aprobar», whatever the agent's level, and [connectors.md](../ongoing/connectors.md) leaves the change as a separate decision. Until it is taken, a Finanzas at the top level still asks for every invoice, and the promise of the levels is not kept there.
2. **Who may train an agent:** owners only, or also the person who knows that job best? Pick: an owner names its trainer. When two people teach opposite things, today the latest wins, which is wrong for taste.
3. **The name in the app:** «Practicar», «Entrenar», «Playground». Pick: «Practicar», with the intern as the way to explain it.
4. **A real case from Jaime, to start the design from:** a piece of Orgánico's he found bad, and what he would have told an intern sitting next to him. It shows what kind of correction a session has to be able to keep. Asked 2026-12-23; he parked the topic there («ya hablaremos»).

## A first slice, when it starts

**Orgánico, with Jaime as its trainer, on the scripts of its reels** (replaces Finanzas, the first version's pick). He is the expert, he feels the problem, and a bad script costs nothing. Scripts only, no video: rounds are fast and cheap. No levels yet.

It answers the question everything rests on: **after a few sessions, is its first try on a new subject better, to Jaime's eye?** If not, the playground alone won't make it good, and what it keeps from a session is what needs work. Finanzas comes second, to try the shape with cases.
