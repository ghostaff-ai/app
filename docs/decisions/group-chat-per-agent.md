# One chat per agent, shared by everyone with access to it

**Summary:** An agent has one chat; whoever has its level reads or writes in it, and two people who write at once are answered in turn, each as themselves.
**Binds:** apps/engine/src/chat.ts

**Context.** Jaime (2026-11-24): one chat per agent that everyone with access shares, as a WhatsApp group. It replaced one private chat per person and the opt-in shared conversations (three-tabs decisions 3 and 12, chat-permissions).

## Decisions (Jaime, 2026-11-26)

1. **Only the group.** An agent has one chat and nothing else: no private side chat with the agent, no titled topics inside it.
2. **Today's private chats fold into the group**, by date. Ghostaff is at a very experimental stage: the only conversations so far are Álvaro's and Jaime's, so there is nothing private to protect.
3. **Today's shared conversations fold into the group too**, `read` and `write` alike. Every message shows who wrote it (Álvaro, Jaime…): it is everyone's chat with the agent.
4. **`read` («Ver») sees the group and doesn't write; `talk` writes.** The levels keep the meaning they have today.
5. **Two people at once: queue.** A message that arrives while the agent is answering someone else waits, and the agent answers it after, one message at a time, in order. Folding both into one reply was the alternative; it would blur whose rights the agent acts with (team-chat.md decision 7), since each reply acts as the person it answers.

6. **Routines lose «Solo para mí».** Every routine is the team's: its answer lands in the group. Anyone who talks to the agent makes one; its creator or an owner changes, pauses or deletes it. (Jaime, 2026-11-26, when the tasks were written.)
7. **Pushes in the group go to whoever follows it**: today's rule for shared conversations (`follows_thread`: wrote, read or was @mentioned in it). The person the agent answers always follows, having written. (Jaime, 2026-11-26.)

Consequence of 2 and 3, to handle in the fold: what the agent did on its own was copied into each person's private chat (three-tabs.md, decision 12), so the merged group would hold the same report once per person. The fold keeps one of each.

## Consequences

- **Privacy.** Everything a person tells the agent is read by everyone with access to it. Today a member can ask Finanzas something without the owner reading it; in the group they can't. The access level per agent becomes the only privacy control.
- **The agent's context.** With several people writing, the last 40 messages fill faster and mix topics. Jaime doesn't think a turn should carry the last 40 messages at all, but its memory and a few recent ones: [agent-context.md](agent-context.md).
- **Acting with the asker's rights** (team-chat.md decision 7) still works message by message: the agent acts as the person whose message it is answering.
- **Simpler.** One thread per agent, no copies of the agent's own reports, no visibility to choose.
- **A queued message from someone other than the caller** is answered without their session, so without the settings tools in that turn.

**Checked (2026-12-22).** On the beta nobody had written within minutes of someone else, so two people wrote 81 ms apart to one agent on a local stack with a real model: one chat, both signed, each answered in turn. It found that the second turn didn't see the first answer and gave it again (#408).
