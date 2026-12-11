# The desktop's columns: drag them wider, fold them away

**Priority:** medium — Jaime (2026-12-11): on the web the chat can't be made wider, and no column can be put away
**Gate:** none
**Next:** PR 1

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
4. **The columns beside each other drag**: desk ↔ chat, and Conexiones' list ↔ the connection open beside it. Each has a minimum and a maximum width, so no column becomes unreadable. A double click on a handle puts it back to its default width.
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

- **Two groups of panels.** The root desktop layout (`app/(app)/_layout.tsx`) becomes one group: sidebar · Conexiones' list (when present) · the stack. The chat's screen on a desktop becomes a second, nested group: desk · chat. Each group keeps its layout under its own key (`ghostaff.layout.root`, `ghostaff.layout.desk`), with stable panel ids, so the list appearing only under Conexiones doesn't reset the others.
- **Widths in pixels where they mean something**: the sidebar's 240 px and its rail, the list's 340 px and the chat's 460 px stay the defaults; the desk takes the rest. Limits (builder's call, to check by eye): the chat from ~360 px to ~70 % of its group, the list from ~260 to ~480 px.
- **Where the controls are.** The sidebar's fold button sits at its top, beside the space switcher. The desk and the chat each have a fold button on their handle; once folded, their edge strip opens them. A keyboard shortcut is not part of this plan.
- **One small web-only module** (`components/desktop/Panes.web.tsx`, with a native `Panes.tsx` that is never reached and says so) wraps the library: the groups, the handle in the app's look (a line in `border-line` that thickens on hover, `col-resize` cursor) and the folded strip. Screens use it, not the library, so swapping the library later touches one file.
- **`DESK_CHAT_WIDTH` and `DESKTOP_LIST_WIDTH`** become those panels' default widths in `lib/layout.ts`; the chat header's `titleMax` already reads the screen's measured width, so it follows a wider or narrower chat.

## Tasks

**PR 1, the desk and the chat** (`feat/resizable-desk`): the dependency, `Panes.web.tsx`, desk ↔ chat dragging and folding, remembered. What Jaime asked first.

**PR 2, the sidebar and Conexiones' list**: the root group, the sidebar's rail, the list's handle and fold.

Each PR: unit tests for what is ours (defaults, limits, what one folded column does to the other); checked by eye in Chrome on `localhost` at 1024 px and at a wide screen, dragging, folding, reloading.
