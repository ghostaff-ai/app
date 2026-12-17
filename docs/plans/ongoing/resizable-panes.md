# The desktop's columns: drag them wider, fold them away

**Priority:** medium — Jaime (2026-12-11): on the web the chat can't be made wider, and no column can be put away
**Gate:** none
**Next:** both PRs built (PR 1 #244, PR 2 this one); what is left are the review minors below, for Jaime to pick or retire

Jaime's request (2026-12-11), looking at an agent's desk on the web: «quiero poder deslizar el chat hacia la izquierda o la derecha haciéndolo más ancho y a su vez poder cerrar y abrir las dos secciones», and then «todas las secciones estaría bien poder plegarlas».

Today the desktop layout (≥ 1024 px, web only, `lib/layout.ts`) has up to four columns, all fixed:

| Column | Where | Width today |
|---|---|---|
| Sidebar | `components/Sidebar.tsx`, in `app/(app)/_layout.tsx` | 240 px (`w-60`) |
| Conexiones' list (only under Conexiones) | `components/DesktopListColumn.tsx` | 340 px (`DESKTOP_LIST_WIDTH`) |
| The agent's desk | `AgentPage beside` in `app/(app)/chat/[agent].tsx` | the rest |
| The chat | same screen | 460 px (`DESK_CHAT_WIDTH`) |

It builds on [desktop-web.md](desktop-web.md) (decision 5, the list beside its item) and [sede-and-trays.md](sede-and-trays.md) (decision 2, the desk beside the chat), and reopens neither: the columns stay the same, they only become movable and foldable.

## Decisions (Jaime, 2026-12-11)

1. **Every column folds.** The sidebar, Conexiones' list, the desk and the chat.
2. **The sidebar folds to a rail of its icons**, not to nothing: folded away entirely, the desktop would have no navigation. The rail keeps the badge on Decisiones, and each icon has its label as a tooltip.
3. **The desk and the chat fold all the way**, leaving a slim strip on the edge with the column's icon and name that opens it again. One of the two always stays open: folding one gives the other the whole width.
4. **The columns beside each other drag**: desk ↔ chat, and Conexiones' list ↔ the connection open beside it. Each has a minimum and a maximum width, so no column becomes unreadable. (The chat has no maximum, or the desk couldn't fold, decision 3; the desk's minimum bounds the drag instead: Jaime's OK, 2026-12-12.) A double click on a handle puts it back to its default width.
5. **The browser remembers** widths and what is folded, across agents and reloads. It is one person's layout on one browser: not stored in the account.
6. **Built on `react-resizable-panels`** (v4), web-only (Approaches).
7. **Nothing changes below 1024 px or on a phone.**

## Approaches

| | What | Trade-off |
|---|---|---|
| **A. `react-resizable-panels`** (chosen) | The reference library for this on the web: drag by mouse and touch, keyboard and screen-reader handles, min/max, collapse, persistence | One more dependency; the panels are DOM `div`s with React Native views inside, so it lives in `.web.tsx` files (as `GoogleButton.web.tsx` does) |
| B. Our own `ResizableSplit` | `View`s and pointer events, all React Native, no dependency | We write and keep the drag, keyboard access, limits and storage ourselves: the edge cases that break unnoticed |
| C. CSS `resize` | A grab corner on the column | No folding, a poor grip; set aside |

Jaime chose A: the most maintainable, since its edge cases are the library's.

## How it fits

- **Two groups of panels, and the sidebar beside them.** The root desktop layout (`app/(app)/_layout.tsx`) has the sidebar, a plain column that folds to its rail and remembers it under `ghostaff.layout.sidebar` (it doesn't drag), then one group: Conexiones' list (when present) · the stack, under `ghostaff.layout.list`, one layout per set of panes. The chat's screen on a desktop is a second, nested group: desk · chat, under `ghostaff.layout.desk`. Panel ids are stable, so the list appearing only under Conexiones doesn't reset the others, and the stack is a pane of the outer group with or without the list, so it never remounts.
- **Widths in pixels where they mean something**: the sidebar's 240 px and its rail and the list's 340 px stay the defaults; the chat takes 55 % beside the desk (460 px until 2026-12-17, when Álvaro asked for the chat to be the wider of the two). Limits: the chat from 360 px, the desk from 320 px, the list from ~260 to ~480 px (builder's call, PR 2). The chat has no maximum: a maximum would stop the desk from folding (decision 3), and the desk's minimum already keeps it readable; dragging past it folds the desk.
- **Where the controls are.** The sidebar's fold button sits at its foot, beside the person's name (PR 2: beside the space switcher it cut the space's name short). The desk and the chat each have a fold button on their handle; once folded, their edge strip opens them. A keyboard shortcut is not part of this plan.
- **One small web-only module** (`components/desktop/Panes.web.tsx`, with a native `Panes.tsx` that is never reached and says so) wraps the library: the groups, the handle in the app's look (a line in `border-line` that thickens on hover, `col-resize` cursor) and the folded strip. Screens use it, not the library, so swapping the library later touches one file.
- **The default widths** live in `lib/layout.ts` as `DESK_PANES` and `LIST_PANES` (they replaced `DESK_CHAT_WIDTH` and `DESKTOP_LIST_WIDTH`); the chat header's `titleMax` already reads the screen's measured width, so it follows a wider or narrower chat.

## Tasks

**PR 1, the desk and the chat** (`feat/resizable-desk`, landed in #244): the dependency, `Panes.web.tsx`, desk ↔ chat dragging and folding, remembered. What Jaime asked first.

**PR 2, the sidebar and Conexiones' list**: the root group, the sidebar's rail, the list's handle and fold.

**Left from PR 1's review** (2026-12-11), for PR 2 or a fix of their own:
- **Folding unmounts the pane.** Reopening the chat loses its scroll and anything open in it (a recording, a sheet); reopening the desk loads it again; crossing 1024 px now remounts the chat too. Hiding a folded pane's content instead of unmounting it keeps all of that.
- **A reload with a pane folded shows it open for a frame**: which panes are folded is known only from the library's first resize callback, so the content mounts in 28 px and starts loading. Reading the saved layout first would avoid it.
- ~~**`Pane` registers its panel's handle during render**~~: done in PR 2, a layout effect with a cleanup.
- ~~**The fold and open copy live in two places**~~: done in PR 2, one table by pane id (`components/desktop/paneCopy.ts`).
- **The fold buttons are 22 px**, under AGENTS.md's 44-px tap target: fine for a mouse, small for a touch screen.
- The library saves the layout under `react-resizable-panels:<storageId>`, not `<storageId>` alone.

**Left from PR 2's review** (2026-12-12):
- **Widths are saved as shares of the group, not pixels.** Within a visit the library keeps a pane's pixels, but a reload after the space around the group changed (the sidebar folded elsewhere, another window size) brings the list and the chat back at the same share, so a little wider or narrower. Rescaling `keepPixelSize` panes' saved layout to pixels would fix it.
- **Folding or opening the sidebar from the keyboard loses the focus**: the open sidebar and the rail are two trees, so the button remounts and the focus falls to the page.
- **A tooltip with nothing to say still shows** (`data-tip=""`, the switcher while the space loads): `[data-tip]:not([data-tip=''])` in `global.css`.
- **`webTip(...) as object`** hides the `Pressable`'s props from the typechecker, and `Pane`'s union lets a foldable id through without `folds`, so its handle would show a fold button that does nothing.
- **Untried in a browser**: the handle's 24-px reach over the list's scrollbar (where scrollbars always show), and the stack now inside the panel's scrolling `div` (a stray pixel could add a scrollbar; `touch-action` on a 1024-px touch screen).

Each PR: unit tests for what is ours (defaults, limits, what one folded column does to the other); checked by eye in Chrome on `localhost` at 1024 px and at a wide screen, dragging, folding, reloading.

## PR 1, step by step

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** on a desktop, the agent's desk and its chat drag wider or narrower and each folds to a strip, remembered by the browser.

**Architecture:** three thin components of ours (`PaneGroup`, `Pane`, `PaneHandle`) in `components/desktop/Panes.web.tsx` wrap `react-resizable-panels` v4 (`Group`, `Panel`, `Separator`, `useDefaultLayout`, `usePanelRef`); `Panes.tsx` is the native twin, a plain row, which only jest and a phone resolve (neither ever draws the desktop). The folded strip is a React Native component, shared and unit-tested.

**Tech stack:** Expo 58 web (react-native-web 0.21), NativeWind, `react-resizable-panels@^4.27.2`, jest-expo.

**Spec:** this file, Decisions 3–7 and «How it fits».

### Global constraints

- Desktop only: nothing changes when `useIsDesktop()` is false.
- Defaults: chat 460 px; desk the rest. Limits: chat from 360 px; desk from 320 px (no maximum, see «How it fits»). Folded strip: 28 px.
- Storage key: `ghostaff.layout.desk`, panel ids `desk` and `chat`, in `localStorage` (the hook's default).
- Copy: strips «Mesa» and «Chat»; buttons «Plegar la mesa», «Plegar el chat», «Abrir la mesa», «Abrir el chat».
- Work in a worktree off `origin/develop` (AGENTS.md, Branches); land with `pnpm pr:land`.

### Review focus

The web file doesn't run under jest (jest-expo resolves the native twin), so these are checked by eye in Chrome, Task 2 step 3:

1. **The narrowest desktop** (1024 px wide, sidebar 240): desk 320 + chat 460 must fit; dragging the chat wider stops at the desk's minimum, then folds the desk. Expected: the library holds the limits.
2. **A fold button pressed on the handle** must fold, not start a drag. Expected: `onPointerDown` on the button stops propagation.
3. **A saved layout that is garbage** (`localStorage.setItem('ghostaff.layout.desk', 'x')`, reload). Expected: the default layout, no crash.
4. **Crossing 1024 px** (narrow to phone layout and back) and **switching agent**. Expected: the saved layout comes back each time.
5. **Dark mode.** Expected: the handle and the strip use the theme's colours (`var(--c-line)`, `bg-surface`).

---

### Task 1: the panes

**Files:**
- Modify: `apps/mobile/package.json` (dependency), `pnpm-lock.yaml`
- Modify: `apps/mobile/lib/layout.ts` (constants below)
- Create: `apps/mobile/components/desktop/FoldedStrip.tsx`
- Create: `apps/mobile/components/desktop/Panes.web.tsx`, `apps/mobile/components/desktop/Panes.tsx`
- Modify: `apps/mobile/global.css` (the handle's look)
- Test: `apps/mobile/__tests__/FoldedStrip.test.tsx`

**Interfaces (produces):**

```ts
// lib/layout.ts
export const FOLDED_PANE_WIDTH = 28;
export const DESK_PANES = {
  storageId: 'ghostaff.layout.desk',
  desk: { id: 'desk', minSize: 320 },
  chat: { id: 'chat', defaultSize: 460, minSize: 360 },
} as const;

// components/desktop/FoldedStrip.tsx
export function FoldedStrip(props: { label: string; icon: PhosphorIcon; onOpen: () => void }): JSX.Element;

// components/desktop/Panes(.web).tsx — same exports in both files
export function PaneGroup(props: { storageId: string; children: ReactNode }): JSX.Element;
export function Pane(props: {
  id: string; label: string; icon: PhosphorIcon;
  defaultSize?: number; minSize: number; maxSize?: string;
  keepPixelSize?: boolean; testID?: string; className?: string; children: ReactNode;
}): JSX.Element;
export function PaneHandle(props: { before: string; after: string }): JSX.Element; // the ids of the panes either side
```

- [ ] **Step 1: write the failing test** `__tests__/FoldedStrip.test.tsx`: rendering `<FoldedStrip label="Chat" icon={ChatsCircle} onOpen={onOpen} />` shows the text «Chat»; the element with role `button` and label «Abrir el chat» calls `onOpen` once on press. With `label="Mesa"` its button is «Abrir la mesa».
- [ ] **Step 2: run it, see it fail:** `pnpm --filter ghostaff-mobile test FoldedStrip` → cannot find module.
- [ ] **Step 3: `FoldedStrip`.** A full-height `Pressable` in `bg-surface`, `FOLDED_PANE_WIDTH` wide: the icon on top, the label underneath written vertically. Its accessibility label comes from a map `{ Mesa: 'Abrir la mesa', Chat: 'Abrir el chat' }` keyed by `label` (typed as `'Mesa' | 'Chat'`, so a new pane adds its copy here).
- [ ] **Step 4: run it, see it pass.**
- [ ] **Step 5: add the dependency** from `apps/mobile`: `pnpm add react-resizable-panels@^4.27.2`. It is plain JS, so the native fingerprint shouldn't move (an over-the-air update, not a new build): run `npx @expo/fingerprint apps/mobile` before and after the add and compare the hashes; if it moves, stop and say so.
- [ ] **Step 6: `Panes.web.tsx`.**
  - `PaneGroup`: `useDefaultLayout({ id: storageId })` → `<Group orientation="horizontal" defaultLayout onLayoutChanged style={{ flex: 1 }}>`; a context holding a `Map<string, RefObject<PanelImperativeHandle>>` the panes register into.
  - `Pane`: `<Panel id collapsible collapsedSize={FOLDED_PANE_WIDTH} minSize maxSize defaultSize groupResizeBehavior={keepPixelSize ? 'preserve-pixel-size' : 'preserve-relative-size'} panelRef onResize>`; `onResize` sets `folded` from `panelRef.current.isCollapsed()`. Folded, it draws `<FoldedStrip onOpen={() => ref.expand()} />`; open, a `View className="flex-1"` with the children (check in the browser that it fills the panel's height; if not, give the panel `className="flex flex-col"`).
  - `PaneHandle`: `<Separator>` 1 px wide in `var(--c-line)`, with a hit area of ~8 px; on hover it thickens and shows two small round buttons, `CaretLeft` («Plegar la mesa», folds `before`) and `CaretRight` («Plegar el chat», folds `after`), whose `onPointerDown` calls `stopPropagation()`. The labels come from the same kind of map as the strip's.
  - Hover and drag styles in `global.css` on `[data-separator='hover']` and `[data-separator='active']`.
- [ ] **Step 7: `Panes.tsx`**, the native twin: `PaneGroup` a `View className="flex-1 flex-row"`, `Pane` a `View` `{ width: defaultSize }` or `flex-1`, `PaneHandle` a 1-px `border-line` line. A header comment says why it exists (jest and phones resolve it; neither draws the desktop).
- [ ] **Step 8: `pnpm check`** from the repo root → typecheck and every unit test green.
- [ ] **Step 9: commit** `feat(desktop): panes that drag and fold, on react-resizable-panels`.

### Task 2: the desk and the chat use them

**Files:**
- Modify: `apps/mobile/app/(app)/chat/[agent].tsx` (the desktop branch at the end of `Chat`, and `DESK_CHAT_WIDTH` deleted)

**Interfaces (consumes):** `PaneGroup`, `Pane`, `PaneHandle` and `DESK_PANES` from Task 1.

- [ ] **Step 1: the screen.** On a desktop, the root `View`'s two columns become
  `<PaneGroup storageId={DESK_PANES.storageId}>` → `<Pane {...DESK_PANES.desk} label="Mesa" icon={UsersThree}>` (the `AgentPage`) → `<PaneHandle before="desk" after="chat" />` → `<Pane {...DESK_PANES.chat} label="Chat" icon={ChatsCircle} keepPixelSize testID="chat-column">` (the chat column as today). The phone branch is untouched: no group, the chat column with `flex: 1`. Delete `DESK_CHAT_WIDTH` and the desk's `border-r` (the handle draws the line).
- [ ] **Step 2: `pnpm check`** → green.
- [ ] **Step 3: by eye** (`pnpm app:web`, Chrome, signed in on the local stack, memory: ghostaff-local-testing): drag both ways; fold each from the handle and reopen from its strip; drag the chat past its minimum (it folds); double-click the handle (back to 460); reload (layout kept); then the five Review focus cases. Screenshot the folded and widened states for the PR.
- [ ] **Step 4: commit** `feat(chat): the desk and the chat drag wider and fold, on a desktop`, then `pnpm pr:land` until it exits `0`, and reap the worktree with what it prints.

## PR 2, step by step

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Same tech stack and checks as PR 1.

**Goal:** on a desktop, the sidebar folds to a rail of its icons, and Conexiones' list drags wider or narrower and folds to a strip; the browser remembers both.

**Rulings on «How it fits»** (2026-12-12, builder's calls):
- **The sidebar is not a panel of the library.** It doesn't drag (decision 4), so it is a plain column, 240 px or a 64-px rail, and whether it is folded is a flag of its own in `localStorage` (`ghostaff.layout.sidebar`), read synchronously so a reload draws it folded from the first frame. The library's group is only Conexiones' list and the page beside it.
- **That group always wraps the stack**, with or without the list, so the stack never remounts when Conexiones opens or closes; `useDefaultLayout`'s `panelIds` keeps one layout per set of panes, under `ghostaff.layout.list`.
- **Two of PR 1's minors go in passing**, since this PR adds a pane: one table keyed by pane id holds each foldable pane's name, icon and fold/open copy (`components/desktop/paneCopy.ts`), and a pane registers its handle in a layout effect that removes it on unmount. The other minors stay listed above.
- **The rail's tooltips** are CSS (`[data-tip]`, the label in the app's look beside the icon): react-native-web doesn't forward `title`.

### Global constraints

- Desktop only; nothing changes when `useIsDesktop()` is false.
- Sidebar: 240 px open, 64 px folded. List: 340 px by default, from 260 to 480 px; the page beside it from 400 px. Folded strip: 28 px.
- Storage: `ghostaff.layout.sidebar` (`'1'` folded), `ghostaff.layout.list` (the library's, with `panelIds`).
- Copy: «Plegar la barra lateral», «Abrir la barra lateral»; the list's strip «Conexiones», «Plegar la lista», «Abrir la lista».

### Review focus

1. **Opening and leaving Conexiones** with the list dragged or folded: the stack keeps its history (back arrow still there), the list comes back as it was.
2. **The narrowest desktop**: 1024 px, sidebar open, list at 480: the page keeps 400 px, the list stops short.
3. **The rail's badge** on Decisiones still counts, and each icon's tooltip shows on hover and on keyboard focus.
4. **A reload with the sidebar folded**: the rail from the first frame, no flash of the open sidebar.
5. **Garbage in storage** (`ghostaff.layout.sidebar` = `x`): the sidebar open, no crash.

### Task 1: the pane table and the list's panes

**Files:** create `components/desktop/paneCopy.ts`; modify `FoldedStrip.tsx`, `Panes.web.tsx`, `Panes.tsx`, `lib/layout.ts`, `components/DesktopListColumn.tsx`, `app/(app)/_layout.tsx`, `app/(app)/chat/[agent].tsx`; test `__tests__/FoldedStrip.test.tsx`.

**Interfaces (produces):**

```ts
// components/desktop/paneCopy.ts
export const PANES = {
  desk: { name: 'Mesa', icon: UsersThree, fold: 'Plegar la mesa', open: 'Abrir la mesa' },
  chat: { name: 'Chat', icon: ChatsCircle, fold: 'Plegar el chat', open: 'Abrir el chat' },
  connections: { name: 'Conexiones', icon: LinkSimple, fold: 'Plegar la lista', open: 'Abrir la lista' },
} as const;
export type FoldablePane = keyof typeof PANES;

// FoldedStrip({ pane: FoldablePane, onOpen })
// Pane: { id: FoldablePane; folds: true } | { id: string; folds?: false }, plus sizes as in PR 1 (maxSize: number | string)
// PaneGroup({ storageId, panelIds?, children }); PaneHandle({ before, after? }) — a fold button for each side given

// lib/layout.ts
export const LIST_PANES = {
  storageId: 'ghostaff.layout.list',
  list: { id: 'connections', defaultSize: 340, minSize: 260, maxSize: 480 },
  page: { id: 'page', minSize: 400 },
} as const; // replaces DESKTOP_LIST_WIDTH
```

- [ ] RED: `FoldedStrip` takes `pane`; a test that `pane="connections"` shows «Conexiones» and its button «Abrir la lista»; the existing two cases rewritten to `pane`. Run, see it fail.
- [ ] GREEN: `paneCopy.ts`, `FoldedStrip` reads it; `Pane` and `FoldButton` read it too (the two maps of PR 1 go); refs registered in `useLayoutEffect` with cleanup. `[agent].tsx` passes `folds` and drops `label`/`icon`.
- [ ] `DesktopListColumn` becomes the list's `Pane` and its handle (or nothing off Conexiones); `_layout.tsx` wraps it and the stack in `<PaneGroup storageId panelIds>`, the stack in `<Pane {...LIST_PANES.page}>`, in a stable position.
- [ ] `pnpm check` green; commit `feat(desktop): Conexiones' list drags wider and folds`.

### Task 2: the sidebar's rail

**Files:** create `lib/desktopPrefs.ts`; modify `components/Sidebar.tsx`, `components/icons.tsx` (`SidebarSimple`), `global.css` (`[data-tip]`); test `__tests__/desktopPrefs.test.ts`, `__tests__/Sidebar.test.tsx`.

**Interfaces (produces):** `useSidebarFolded(): [boolean, (folded: boolean) => void]` in `lib/desktopPrefs.ts`, over `localStorage` when there is one (absent: open, and not remembered).

- [ ] RED: `desktopPrefs` — no storage → open; `'1'` → folded; `'x'` → open; setting it writes `'1'`/removes the key. `Sidebar` — pressing «Plegar la barra lateral» hides the labels (each item still reachable by its label) and shows «Abrir la barra lateral»; the Decisiones badge's «N te esperan» stays in the rail. Run, see them fail.
- [ ] GREEN: the hook; the sidebar draws the rail when folded: the space's avatar (the switcher), each item as a 44-px icon with `dataSet={{ tip: label }}`, the badge over the icon's corner, the fold button and the initials at the foot (the open sidebar has the fold button at its foot too, beside the name).
- [ ] `pnpm check` green; by eye in Chrome (as PR 1), the five Review focus cases at 1024 px and wide, light and dark; commit `feat(desktop): the sidebar folds to a rail of its icons`; `pnpm pr:land`.
