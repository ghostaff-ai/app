# One person, two accounts: sign-in that doesn't fork a person

**Priority:** medium — signing in with Google after the email code, with another address, makes a second person
**Gate:** none; either founder picks it up
**Next:** show the address and method in «Tu cuenta», then try Supabase's `linkIdentity` on the local stack

Removing a member, leaving and deleting an account, which this file used to hold, are in [leave-and-export.md](../ongoing/leave-and-export.md).

## What happened (2026-11-28)

A founder appeared twice in Órdago's Personas, both owners: one account from signing in with the email code (which created Órdago on 2026-11-12) and one from Google with another address (from 2026-11-17, with their photo and chats). Supabase links sign-ins only when the email matches, so two addresses make two people. The app had no way to remove either, so the old account was deleted by hand with `scripts/db-admin.sh beta DELETE /auth/v1/admin/users/<id>`, at Álvaro's word, after checking it held nothing but `created_by` references (set to null on delete) and the test organisation Panaderia, deleted with it.

## What the product lacks

Show which method and address the account uses (in «Tu cuenta»), and let a signed-in person link another method (Supabase `linkIdentity`), so signing in with Google after the email code reaches the same account.
