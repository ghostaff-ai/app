# Choosing the chat's wallpaper

**Priority:** medium — Jaime asked for it; nothing waits on it
**Gate:** blocked:Jaime approves this design
**Next:** once approved, write the implementation plan and build it on `feat/chat-wallpapers`

Jaime (2026-12-25): he wants variety, choosing the background from the app as in WhatsApp, and he liked the background from before the ghosts better. It replaces «choosing a wallpaper stays out» in [chat-look.md](chat-look.md).

## What it does

- **One wallpaper for every chat, and another for a single chat if you want.** A chat's own wins over the general one; «Usar el fondo general» removes it. The new-agent screen uses the general one.
- **Drawing × colour.** About five drawings (plain, gradient, ghosts and two new ones) in about eight colours, each colour with a light and a dark version that follows the phone's setting.
- **Your own photo**, from the library, with four steps of dimming. It fills the chat, cropped to fit.
- **The default is the plain grey from before the ghosts** (`#F3F3F7`, dark `#0C0D13`), for everyone. The ghosts and today's lavender gradient stay as choices.
- **Only you see it.** Nothing about it leaves the device.

## Where

- «Tu cuenta» → «Fondo de los chats»: the general one.
- General's info and an agent's sheet → «Fondo de este chat».
- Both open the same screen: a preview with real bubbles on top; below, drawing, colour, «Elegir una foto», the dimming (only with a photo) and, for one chat, «Usar el fondo general». A tap applies at once; there is no save button.

## Approaches

- **Drawings and colours in code, plus your photo (picked by Jaime, 2026-12-25).** Some forty combinations that weigh nothing, stay sharp and have a dark version. They are simple backgrounds, not landscapes; a photo covers that.
- A gallery of ready-made images: showier, but a heavier app, licences, and a dark version of each.
- Plain colours and a photo: the simplest, but short of the variety he asked for.

Where it is kept: **on the device (Jaime, 2026-12-25)**, not in the account. So it is chosen again on each device and lost on reinstalling.

## Constraints

- **Exception to rule 6 of AGENTS.md** (no setting ships unless the main agent can change it too): the engine cannot reach what lives only on a device. Like Equipo's filter, this is how one device shows the app, not a setting of the organisation. If it ever moves to the account, rule 6 applies.
- **Text stays readable on any background.** Grey text drawn straight on the wallpaper (an empty chat, the notes above the composer) goes on a pill. The pill must pass WCAG AA over a black and a white photo, in light and dark, and each colour is checked too: a unit test covers both.
- **Kept per person**, so two people who share a device don't see each other's. It survives signing out; deleting the account deletes it, photo included.
- **A photo is shrunk before it is kept**, and replacing or removing it deletes the old file. If it can't be kept, the screen says so and the previous wallpaper stays. If its file is gone, the chat shows the default.
- **No flash:** the chat never shows one wallpaper and then another as it opens.
- No new dependencies.

## Not included

Syncing between devices, a gallery of landscapes, a different wallpaper for light and dark, changing the bubbles' colours, and one person choosing it for everyone.

## Left to the builder

- The exact colours and the two new drawings; Jaime sees them on the beta.
- The storage shape. `lib/queueFiles.ts` and its web version already keep files on the device: share that code rather than copy it, without mixing photos into the send queue.
- It touches `apps/mobile/lib/**`, so it lands with `pnpm pr:land`.
