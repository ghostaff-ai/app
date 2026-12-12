# Hold the space's tab to switch spaces where you are

**Priority:** medium — Álvaro (2026-12-12): «if I press the Empresa button for more than X seconds, it opens a selector right there with all my companies … I'm not moved to the Empresa tab»
**Gate:** none
**Next:** seen on an iPhone in a beta build; then the plan is done

## Decisions (Álvaro, 2026-12-12)

1. **A hold of half a second on the space's tab** (Empresa, or Perfil in a personal space) opens «Tus espacios» as a sheet over the screen you are on, with a light tap of the phone. Picking a space switches to it there: no move to Empresa. The sheet is the same list as the switcher screen (`components/SpacesList.tsx`), its create and join rows included, so it opens with one space too.
2. **The phone's own tab bar stays** (app-design.md, decision 25). It tells the app about taps only, so the hold comes from a native module of our own, `apps/mobile/modules/tab-hold`, rather than from drawing a tab bar in JS. It finds the bar the native tabs draw (iOS's `UITabBar`, Android's Material `NavigationBarMenuView`) and says which tab was held, by its label. On iOS the bar's own gestures wait for the hold to fail, so a hold never also selects the tab; on Android the hold replaces the tab's tooltip.
3. **It ships in a new build**, not over the air: the fingerprint counts `modules/` (`fingerprint.config.js`). A build without the module, and the web, simply have no hold (`requireOptionalNativeModule`).

## Risks

- The module reads the native tab bar's views, which react-native-screens and the OS draw. A new version of either could change them: on iOS the label lookup falls back to the tab's position; on Android the class name is kept from R8 by a keep rule (`app.config.ts`). `.maestro/flows/ci/create-personal.yaml` holds Perfil on Android on every PR; iOS is only seen on a phone.

## Tasks

- [x] `modules/tab-hold` (Swift and Kotlin), `useTabHold`, `SpacesSheet`, the shared `SpacesList`; jest and the Maestro hold
- [ ] Seen on an iPhone (iOS 26) and an Android phone in a beta build
