# Keeping a portal's session, per person and portal

**Priority:** low until logins repeat.
**Gate:** Jaime decides. It reverses a non-goal of [browser-live-view.md](../ready/browser-live-view.md) («Keeping a person's session, cookies or password between runs»).
**Next:** decide. The recommendation is not yet: count first how many hand-offs are a repeated login to the same portal.

## Proposal

- After a hand-off that signed in, the app asks «¿Guardar esta sesión para la próxima vez?». Off unless the person says yes, for that portal only.
- What is kept: that site's cookies and local storage. Never the password.
- Where: encrypted in the vault, by organisation, person and agent. Loaded only in a run for that same person, only for that site.
- It ends when the person removes it (a list in the agent's sheet), after 30 days, or when the portal closes it.

## For and against

- **For:** one login serves every application to that portal, with no person waiting at each run.
- **Against:** a stored session is as good as a password while it lasts. A page's hidden instruction could misuse it in any later run, not only in the one where the person signed in; today it dies with the run.
- **It does not help Ashby:** its problem is the send, not a login ([finish-on-your-device.md](finish-on-your-device.md)).
- Some portals tie a session to a network or a device, and it would not survive.

## Why not yet

The login that failed most (SuccessFactors, Suntory) failed while the live view repeated letters, fixed on 2026-12-30. The accounts seen so far are one per company, so a kept session would be used again only for the same company.
