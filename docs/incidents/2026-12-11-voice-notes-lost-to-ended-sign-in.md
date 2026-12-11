# 2026-12-11: two voice notes lost to a sign-in another device ended

## What happened

Álvaro recorded a voice note of 4:19 in Ghostaff's General on his Android phone (beta). It showed «No se ha
enviado la nota» and «Enviar» did nothing. The engine had refused every attempt with 401 since 13:17 UTC: a
sign-out elsewhere (the web, around then, while agents were signing his accounts in and out) had ended every
session of his, because supabase-js's `signOut()` ends all of them by default. The phone's access token still
passed the database (text messages went through), but the engine checks the session with `auth.getUser`,
which refuses an ended one, so voice notes and agent replies failed.

The note lived only in the app's memory: the recording's file was deleted once read, and nothing let him
play it or save it. A beta build is not debuggable, so it could not be copied off the phone over adb either.
He recorded it again (4:05) without signing in again, and lost that one the same way.

## Scope

One person, two notes, beta. Any signed-in device of a person was exposed whenever another of theirs signed out.

## Recovery

None for the two notes. Signing out and in again on the phone gave it a working session.

## Fixes

- Signing out ends only that device's session (`signOut({ scope: 'local' })`, `AuthContext.tsx`).
- A note that didn't go stays on the phone as a file, per chat, until it is sent or discarded, can be
  listened to, and comes back when the chat opens again (`lib/unsentNotes.ts`, `useVoiceNote`).
- A send the engine refuses for the sign-in says «Tu sesión ha caducado. Sal y vuelve a entrar: la nota se
  queda guardada en este chat.» instead of «No se ha enviado la nota».
