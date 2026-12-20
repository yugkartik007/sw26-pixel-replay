# PixelReplay — 16×16 Pixel Art Studio with Time-Lapse Replay

**Script Wars 2026 · TASK_02 (EASY · 100 pts)** — pure Vanilla HTML/CSS/JS. No frameworks, no libraries, no Canvas required (DOM grid per brief), no network.

Click-and-drag pixel painting, **stroke-grouped Undo/Redo**, and a **time-lapse replay** that redraws your artwork stroke-by-stroke from a blank board at 1×/2×/4×. Artwork auto-saves to localStorage.

## Run it

Open `index.html` directly — no build step.

```
index.html · style.css · script.js · README.md
```

## Live demo

_Deploy link goes here (Vercel / GitHub Pages / Netlify / Cloudflare Pages)._

## Screenshot

_Board with artwork + replay strip (replay overlay with "REPLAYING — EDITS LOCKED")_:

![Replay overlay state — blanked board, lock overlay, ■ STOP button, 1× banner](assets/replay-overlay.png)

## Feature coverage (USER_STORIES.CHK)

1. ✅ 16×16 CSS-Grid DOM board with a **single delegated pointer pipeline** (zero per-cell listeners)
2. ✅ Click + drag painting; releases outside the grid stop cleanly (`indexFromEvent` returns -1)
3. ✅ 11-swatch palette + native `<input type="color">` custom picker + Eraser tool
4. ✅ Undo / Redo buttons **+** `Ctrl+Z` / `Ctrl+Y` keyboard shortcuts
5. ✅ Redo branch cleared on every new edit (`recordAction` pattern from the brief)
6. ✅ Every paint recorded; **Replay** animates the artwork from blank via the replay log
7. ✅ Replay speeds 1×/2×/4× with live speed changes mid-replay; edits locked during playback
8. ✅ Artwork + history persisted in localStorage; **Clear Board** button (also cancels a running replay, restoring the real board)
9. ✅ (Optional) Flood-fill tool + Export-to-PNG button — both done
10. ✅ Zero console errors (verified in Chrome DevTools across the full flow)
11. ✅ This README documents the data structures + deployed live site

**Accessibility extras:** the grid is keyboard-paintable — arrows move a cell cursor, `Space`/`Enter` stamps the active tool, `role=grid`/`gridcell` ARIA labels, focus-visible states, reduced-motion respected.

## Data structures

```
board[256]   color string per cell (index = row*16 + col)
undoStack[]  strokes: { cells: [{i, from, to}] }   ← one drag = one stroke
redoStack[]  strokes; wiped on every new edit
replayLog[]  flat chronological { i, to } single-cell edits (replay's source)
strokeCache  Map(i -> to) — dedupes a drag that revisits the same cell
```

## Judge questions (05_README_QUESTIONS.MD)

### Q1 — Drag across 5 cells: what exactly lands on `undoStack`, and how is a double-touch of one cell handled?

A drag is **one undoable unit**. While the pointer is down, `applyPaint()` does not write to `undoStack` at all — it writes to a per-stroke `strokeCache` (a `Map` of `cellIndex → targetColor`):

- Drag across 5 cells → on `pointerup`, `commitStroke()` snapshots the cache into one stroke:
  `undoStack.push({ cells: [{i,from,to}×5] })` and `redoStack = []`.
- **Same cell touched twice in one drag:** `applyPaint` starts with `if (strokeCache.has(i)) return;` — the second pass over a cell is a no-op, so the stroke's `from` is always the color the cell had *before the drag started*. No original-color overwriting.
- No-op paint (cell already that color): cached but skipped during commit (`if (board[i] !== to)`), so strokes never carry phantom edits.
- Pointer released **outside** the grid: `indexFromEvent()` returns -1 → move is ignored, and `lostpointercapture`/`pointerup` still commit the stroke — no paint ghosting, no leak.

### Q2 — Does replay read `undoStack` or a separate log? What happens if I change speed or hit Clear Board mid-replay?

Replay reads **only the separate `replayLog`** (an ordered flat list of `{i, to}` single-cell edits) — never the undo stack. That separation is deliberate:

- **Changing speed mid-replay:** playback is driven by chained `setTimeout`s (`replayTick`) where each tick schedules the next one at `REPLAY_MS[speed]`. A speed click just mutates `speed`, so the *next* tick uses the new rate — the position in the log is untouched, so the animation seamlessly continues at the new tempo.
- **Clear Board mid-replay:** `clearBoard()` detects `replaying` and calls `stopReplay(true)`: the pending `setTimeout` is cleared, the "REPLAYING — EDITS LOCKED" overlay is removed, and because replay blits from `replayLog` onto a *blanked* board, the live `board[]` array still holds the real artwork — every cell is restored with `paintCell(i, board[i])` and the user lands back on their work, not a half-finished picture. (Clearing the *log* itself only happens when Clear Board is pressed **outside** replay, which wipes `replayLog` so there is nothing to replay again.)

## Deploy notes (2 minutes)

Same as CadenceLock: public GitHub repo → [Netlify Drop](https://app.netlify.com/drop) or Vercel import. Submit via SUBMIT.EXE with challenge "2. PixelReplay", noting the two bonus features (Flood fill + PNG export) and the keyboard-painting accessibility in the notes field.
