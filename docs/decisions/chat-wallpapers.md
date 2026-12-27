# Choosing the chat's wallpaper

**Summary:** Each person picks the chats' background (a drawing in a colour, or a photo), for all or for one; it stays on the device, and words over it go on a pill.
**Binds:** apps/mobile/lib/wallpapers.ts, apps/mobile/lib/wallpaperStore.ts, apps/mobile/components/chat/Wallpaper.tsx, apps/mobile/app/(app)/fondo.tsx

**Context.** Jaime (2026-12-25) wanted variety, choosing the background from the app as in WhatsApp, and liked the plain one from before the ghosts better. He approved this design on 2026-12-27.

**Decision.**

- **One for every chat, and another for a single chat if you want**, whose own wins. The new-agent screen uses the general one. «Tu cuenta» opens the first; General's info and an agent's sheet, that chat's.
- **Five drawings × eight colours, made in code**, each colour light and dark, or a photo with four steps of dimming. A gallery of ready-made images was turned down: a heavier app, licences, and a dark version of each.
- **The default is the plain grey of the rest of the app**, for everyone. The ghosts and the lavender gradient are choices.
- **Kept on the device, not in the account** (Jaime, 2026-12-25), per person. It is chosen again on each device and lost on reinstalling; signing out keeps it, deleting the account deletes it, photo included.

**What this binds.**

- **An exception to rule 6 of AGENTS.md**: the main agent can't change it, because the engine can't reach what lives only on a device. Like Equipo's filter, it is how one device shows the app, not a setting of the organisation. If it ever moves to the account, rule 6 applies.
- **No words straight on a wallpaper**: they go on `chip`, which `contrast.test.ts` holds to WCAG AA over a black photo, a white one and every colour, in light and dark.
- **A chat never opens on one wallpaper and then shows another**: what was chosen is read before any screen is drawn (`useWallpapersReady`).
- **What can't be kept is said, and the one before stays**; a photo nothing shows any more is deleted.
