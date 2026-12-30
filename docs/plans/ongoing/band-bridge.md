# Band bridge: Jaime's Veepoo band into his personal space

**Priority:** high for Jaime (2026-12-19): his band arrived and he wants its data in his space, not in the maker's app
**Next:** the band's data is on beta (H7, firmware 00.72.01, samples since 2026-12-18; Jaime wore it from 2026-12-21) and agents read it since #384 (`health_sources`, `health_metrics`, `health_events`, `health_samples`). Still **0 RR records** at 2026-12-21: the bridge now turns the band's automatic measurement on at each connection (band-bridge 55bb99b); after a night worn, check whether RR arrives and confirm its resolution (phase 3). Production needs `health` in its exposed schemas first (environments.md) Since 2026-12-30 the bridge also sends `sleep` records (a stretch's start, end and minutes by stage, counted the day it ends) and syncs by itself once a day, from 10:00; the first night worn is still to be checked against the pulse the band makes up off the wrist (wearables.md, Training and nights).

Jaime (2026-12-19): the sample band he bought (Shenzhen Tianpengyu / Spovan, sold with the «G band» app) arrived. He does not want the maker's app: «quiero que por su api / sdk desde mi espacio de ghostaff tengamos todo esto». The band has no cloud API: it talks Bluetooth to a phone only, through the maker's SDK, which is Veepoo's ([HBandSDK](https://github.com/HBandSDK), Apache-2.0, a closed static library). Context of the band hunt: Jaime's record, `memoria/empresa/wearable.md` and `wearable/sdk-spovan.md` in `jaimerd43/jaime`.

## Goal

Jaime wears the band; a small app of his own on his iPhone reads it over Bluetooth and sends what it reads to his personal space's `health.*`; his agents read it next to his Whoop history, with the same metric names.

## Non-goals

- **The SDK in Ghostaff's app.** About 14 MB of a closed binary with networking code inside, a Bluetooth permission for everyone, for one person's band (Jaime, 2026-12-19: «el resto de gente tendrá un sdk que no les sirve de absolutamente nada»). The bridge is a separate app in Jaime's own GitHub (`jaimerd43/band-bridge`, private, his pick).
- **A product.** If the band ever becomes Ghostaff's own (wearable.md's business idea), the bridge becomes its app then; nothing here is built for other people.
- **Screens to look at the data.** The bridge shows sign-in, the band, and a log; the data is read in Ghostaff.
- **Raw PPG and accelerometer.** Veepoo's SDK gives them only on two custom projects (JH58, G08W); not this band, as far as the headers say.

## Anti-goals

- The service-role key in the bridge (AGENTS.md rule 3): the bridge signs in as Jaime and calls the engine.
- A number in `health.metrics` written by anything but the engine's pure functions.
- Health data in a space that is not the caller's own personal one.

## Approaches

1. **The SDK in Ghostaff's Expo app** as a native module. Rejected: everyone carries it (Non-goals).
2. **Our own implementation of the Bluetooth protocol**, no SDK. Rejected: the only readable SDK (uni-app/WeChat JavaScript) is obfuscated; reverse engineering it is debt that breaks with each firmware.
3. **Chosen: a separate native app (Swift) that links Veepoo's SDK and posts to a new engine endpoint.** Native because the SDK is Objective-C and Bluetooth in the background is iOS's own API; separate so Ghostaff's app is unchanged.

## The contract: `POST /health/ingest`

Behind the engine's usual `Authorization: Bearer <Supabase access token>` (the person, never an OAuth client's token).

```json
{
  "orgId": "<uuid of the caller's personal space>",
  "provider": "veepoo",
  "device": { "id": "<the band's MAC>", "model": "<device name>", "firmware": "<version>" },
  "consentVersion": "band-bridge-v1",
  "records": [
    { "kind": "sample", "externalId": "sample:2026-12-19T10:05", "startsAt": "2026-12-19T09:05:00Z", "endsAt": null,
      "payload": { "date": "2026-12-19", "time": "10:05", "heart_rate_bpm": 62, "steps": 120, "calories_kcal": 4.1, "distance_m": 85, "raw": { } } },
    { "kind": "rr", "externalId": "rr:2026-12-19T03:12", "startsAt": "2026-12-19T02:12:00Z", "endsAt": null,
      "payload": { "date": "2026-12-19", "time": "03:12", "block": 193, "rr_ms": [980, 1000, 960], "raw": [49, 50, 48] } }
  ]
}
```

- **Who may:** the caller must be the creator of `orgId` and `orgId` must be a personal space (the same rule as `health.is_own_space`). Otherwise `403 not_own_space`. An unknown provider or kind is `400`.
- **Source:** one per band, `(org, 'veepoo', device.id)`, created on the first ingest with `consented_at = now()` and `consent_version` from the body; the bridge shows the consent line before its first sync. `device.model` and `device.firmware` go in one record of kind `device`, `externalId = device:<id>`, upserted on each call, so `health.sources` stays brand-neutral.
- **Records:** at most 2,000 a call (`413` above). Upserted on `(source_id, kind, external_id)`, `updated_at = now()`. Idempotent: the bridge may resend.
- **Metrics:** recomputed by a pure function in `@ghostaff/shared/health` (`veepooDailyMetrics`) **for the days the call touched only** (`payload.date`, the band's local day), and written through a new `health.replace_day_metrics(source, days date[], rows jsonb)` (service role only). A source's whole history is never reloaded on each call: an RR record arrives every minute.
- **Response:** `{ "records": <n>, "days": ["2026-12-19", …] }`: `records` counts the body's records (not the engine's own `device` one), `days` the days recomputed, sorted.
- **Validation** (Claude's call, `apps/engine/src/healthIngest.ts`): the whole body is checked before anything is read or written, and each problem is `400 bad_request` with a message naming the field (`records[3].payload.time must be the band's minute, HH:MM`). `device.id` is 1–193 characters (its record's id is `device:<id>`, at most 200), `device.model` and `device.firmware` 1–200, `consentVersion` 1–40. Every record has `startsAt` and `endsAt` (a timestamp or `null`, never left out). `sample` and `rr` need `payload.date` (a real `YYYY-MM-DD`) and `payload.time` (`HH:MM`); a sample's `heart_rate_bpm`, `steps`, `calories_kcal`, `distance_m` may be left out but are numbers ≥ 0 when given; an `rr` needs `block` (a whole number ≥ 0) and `rr_ms` (a list of numbers). The same `(kind, externalId)` twice in one call is a 400. A body over 4 MiB is `413 too_big`; more than 2,000 records `413 too_many_records`. A `device` record in the body is accepted, and the engine's own one, written after it, wins.
- **Races** (Claude's call): two calls touching the same day at once may write that day's metrics in the other order and leave it without the later call's records until the next call touching it. `replace_day_metrics` locks the source's row, so they never collide on a row; the bridge posts one batch at a time.

### Kinds and metrics

A migration widens `health.records.kind` with `sample` (Veepoo's «original data», one every 5 or 10 minutes), `rr` (one block of beat-to-beat intervals a minute) and `device`. `METRICS` gains `steps` (`count`) and `distance_m` (`m`).

`veepooDailyMetrics`, per day:

- `avg_hr_bpm`, `max_hr_bpm`: from the samples' non-zero `heart_rate_bpm`.
- `steps`, `distance_m`, `energy_kj` (from `calories_kcal` × 4.184): summed over the samples.
- `hrv_ms`: RMSSD of the successive RR intervals between 00:00 and 07:00 of that day, keeping intervals of 300–2,000 ms and dropping a pair that differs by more than 20 % (Claude's call: Veepoo's own Lorenz plot uses 00:00–07:00; Whoop's `hrv_ms` is also an RMSSD in sleep). At least 100 valid pairs or no row. Successive means next to each other in a block, or the last of a block and the first of the next one when that block is from the same or the next minute; a missing minute or an empty block breaks the chain, and the 20 % is measured against the pair's first interval (Claude's call).
- Rounding (Claude's call): `avg_hr_bpm` to a whole number, `energy_kj` and `hrv_ms` to 0.1. A field that isn't a number gives no row, never a 0.
- **Resolution caveat:** the SDK's sample code reads one byte per interval as `value × 20 ms`. If that is the band's real resolution, an RMSSD of 20–80 ms is coarse. The payload keeps `raw` so the conversion can be redone once real data is seen.

## The bridge app (`jaimerd43/band-bridge`)

- SwiftUI, iOS 16+, XcodeGen (`project.yml`), Veepoo's frameworks vendored from HBandSDK `iOS_Ble_SDK` 2.2.XX.15 with the dependencies its demo links (FMDB, MJExtension, ABParTool, DFUnits, GRDFUSDK, JL_BLEKit, JLDialUnit, ZipZap). Device only: the SDK has no simulator slice; it runs on an iPhone or on an Apple-silicon Mac as an iPad app.
- **Sign-in:** Supabase email code (the same as Ghostaff's app), against beta by default; tokens in the Keychain, refreshed. The personal space is read with the person's token (`organizations`, `kind = personal`, `created_by = me`).
- **Band:** scan, connect, the factory password `0000`; the log shows name, MAC, firmware, the device's function flags and whether RR is supported.
- **Sync:** on open, on connect, and when iOS wakes it (`bluetooth-central` background mode). Reads the last three days of original data and the RR blocks after the last one sent per day (the band keeps three days of RR), posts them in batches, keeps its cursors in `UserDefaults`.

## Phases

1. **Engine** (`ghostaff-ai/app`, one PR): the migration with its pgTAP, `veepooDailyMetrics` with unit tests, the endpoint with its tests; deployed to beta on merge.
2. **Bridge** (`jaimerd43/band-bridge`): the app above, built and signed with Jaime's team; run by Jaime with the band.
3. **Checked with real data:** the first day of Jaime's band in beta's `health.*`; the RR resolution confirmed or the conversion fixed; this plan moves to done, or to an «ideas» line for sleep (Veepoo's sleep records) once the first need for it appears.
