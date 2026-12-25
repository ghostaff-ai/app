# The Android app dies at launch, now and then (2026-11-30)

## What happened

The `End-to-end (Android)` lane failed at random on many PRs and on `develop`, in a different flow each time, and
passed on a re-run. Nine of those failures, from 2026-11-25 to 2026-11-29, are the same native crash a second or two
after the app starts: the emulator shows its home screen and the flow's next check fails.

```
Fatal signal 11 (SIGSEGV), code 2 (SEGV_ACCERR)
#00 libc.so (android_unsafe_frame_pointer_chase+117)
#01 libc.so (gwp_asan::AllocationMetadata::CallSiteInfo::RecordBacktrace(...)+87)
#02 libc.so (gwp_asan::GuardedPoolAllocator::deallocate(void*)+380)
#03..#10 libhermesvm.so (… hoost_make_fcontext+55)
```

Android 14 and later sample a share of app launches with GWP-ASan, a memory-error detector, whether the app asks for it
or not. When a sampled allocation is freed it records a backtrace by walking frame pointers. Hermes was running on a
stack of its own (the `hoost_make_fcontext` frame), and the walk ran off that stack's end into memory it may not read.
The detector killed the app it was meant to watch; nothing in our code was at fault.

## Scope

Any Android 14+ phone could hit it on a sampled launch: the app closes as it opens and the next launch works. No crash
reporting existed then (it does since 2026-12-25: [app-error-log.md](../decisions/app-error-log.md)), so how often it reached
people is unknown. It cost CI re-runs on most PRs of 2026-11-29.

## Fix

`apps/mobile/plugins/gwpAsanOff.js` sets `android:gwpAsanMode="never"` on the app in the manifest, so no launch is
sampled. A native change: it reaches phones with the next beta build, which `beta.yml` starts on its own.

How to find it again: a CI failure whose `maestro-debug` artifact has a `crash-report.txt` with `gwp_asan` in the
backtrace.
