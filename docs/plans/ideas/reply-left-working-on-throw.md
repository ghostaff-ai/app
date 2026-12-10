# A reply nobody finishes when the turn throws after it started

**Priority:** medium — a transient database error can leave an agent's chat blocked until someone deletes a message by hand
**Gate:** none
**Next:** wrap the steps between `startReply` and `writeReply` in `goOn` (chat.ts) and `offerInterview` (interviewTurns.ts) so a throw marks the reply failed, as `agentTrial.ts` already does, with a test per path

**Propuesto por:** agente desarrollo de Ghostaff, 2026-12-10

## What is wrong

Once `deps.chat.startReply` returns an id, a message in state `working` exists, and while it does `startReply`
returns `null` for that thread (the unique conflict): the agent is «busy». `writeReply` owns finishing it, but some
turns do more awaited work between the two, and a throw there leaves the message `working` with nothing to end it:

- **`goOn`** (chat.ts, after `startReply`): `waited.memberName`, `waited.settle`, `deps.chat.agent`, `orgReach`,
  `reachOf`, `turnsOf`. The claim stays taken too, so the agent cannot be resumed by the person either.
- **`offerInterview`** (interviewTurns.ts, after `startReply`): `deps.chat.org`, and inside `speakUnasked` the
  `orgReach`, `reachOf` and `turnsOf` before `writeReply`. The `offered` row stays too, so a day later the tick turns it
  into a no. (A throw *before* `startReply` was fixed in `fix(engine): the interview is offered again when Dirección's
  reply could not start`.)

`agentTrial.ts` already handles the same case by marking the reply `failed`: the same pattern fits here, plus handing
the claim or the offer back.

## A narrower race next to it

`InterviewStore.remove(orgId)` is an unconditional delete by `org_id`. `offerInterview` uses it to take an offer back
(busy, no AI account, reply could not start). If in that window another chat turn with Dirección in the same
organisation calls the interview tool, which turns an existing row into `open` with `store.update`, the remove deletes
a live interview and the person's acceptance. The window is a few round trips; it is widest on the busy path, where
a reply is being written in that same thread. A `remove` that only deletes a row still `offered` (and started by the
same person) closes it.
