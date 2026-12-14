# A second way to turn voice into text, for when Google's is busy

**Priority:** medium — not urgent while the beta's one person uses it; needed before many companies share it
**Gate:** Álvaro — keep watching after the 2026-12-14 fix; take this up if a spoken note is refused again
**Next:** if it is: compare Chirp 3 with today's model on ~10 of Álvaro's own Spanish notes (quality, speed, price, EU processing), then build the fallback

## Why

Gemini 3.5 Transcribe on Vertex AI (`transcribe.ts`) runs on Google's *shared* pool, pay as you go: no capacity is reserved
for us, and when the pool is tight Google answers 429 «try later». It isn't a fixed quota we can raise. On 2026-12-14 a
Telegram chat import sent notes in a burst; at best about 8 a minute went through, Google refused 168 tries, and a note
Álvaro dictated on a decision was refused four times.

The same day's fix (#289, `liveFirst`) puts a spoken note before imported ones and retries it for about a minute. It adds
no capacity: every organisation still shares one pool, so one company's import can still slow everyone's notes.

## What to build

1. **A fallback for spoken notes**: when Gemini is still busy after its tries, Chirp 3 (Speech-to-Text v2) in the EU
   multi-region. Its own published limit is 300 synchronous requests a minute per region (Google's quota page, 2026-12).
   About 0.016 USD a minute against Gemini's 0.005 (voice.md's research of 2026-11-19); paid only when it takes over.
2. **Imports through Chirp's batch mode** (audio from a bucket, slower, about 0.003 USD a minute), so history never
   competes with people.
3. **An alert** when 429s go past a threshold, so we hear of it before a customer does.

Later, with real volume: Google's reserved capacity (Provisioned Throughput), a fixed monthly cost.

## Check before building

- Chirp's quality on Spanish from Spain in noise: today's model was picked for it (voice.md), with no independent benchmark.
- Prices, limits and EU processing as of that day: the figures above are from November–December 2026.
