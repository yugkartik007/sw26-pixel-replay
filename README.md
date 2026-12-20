# PixelReplay

A 16x16 pixel art editor made with vanilla HTML, CSS, and JS (pure DOM grid, no Canvas for drawing). Supports click-and-drag painting, cell hover/keyboard highlights, Delete-to-erase, stroke-grouped undo/redo, PNG export, and a step-by-step replay of your drawing.

Live demo: https://yugkartik007.github.io/sw26-pixel-replay/

![Painting on the 16x16 grid](screenshots/painting.png)
![Time-lapse replay in progress](screenshots/replay.png)
![Dark mode](screenshots/darkmode.png)

Demo video: [Watch on YouTube](https://youtu.be/7iB7JE0Dod8) · [screenshots/demo.mov](screenshots/demo.mov)

## Features

- **16x16 grid:** Built with CSS Grid and a single set of delegated pointer listeners on `#board`. Works with click, drag, and stops cleanly if you release the mouse outside the grid.
- **Tools & keyboard:** Color palette swatches, custom color picker, Eraser, and a Flood Fill bucket. Hovering highlights the target cell with a high-contrast double ring, and switching to arrow keys moves a single keyboard cursor where `Space`/`Enter` paints and `Delete`/`Backspace` erases.
- **Undo / Redo:** Works with buttons or `Ctrl+Z` / `Ctrl+Y`. Painting something new after undoing clears the redo branch.
- **Time-lapse replay:** Clears the grid visually and redraws every pixel in order at 1x, 2x, or 4x speed while locking edits.
- **Save & export:** Auto-saves to `localStorage`, plus a Clear Board button and PNG export.

## Running locally

Open `index.html` in your browser. No dependencies or build tools.

## Notes on history & replay (`script.js`)

- **Drag strokes (`applyPaint` and `commitStroke`):**
  While dragging, cells aren't pushed to `undoStack` one by one. Instead, `applyPaint()` tracks visited cells in a `Map` called `strokeCache` (`cellIndex -> { from, to }`). If you drag across 5 cells, `commitStroke()` pushes all 5 `{ i, from, to }` entries as a single object onto `undoStack` on `pointerup`, so one drag = one undo step. Because `applyPaint()` checks `if (strokeCache.has(i)) return;` first, moving over the same cell twice during a single drag won't overwrite its original `from` color.

- **Replay log (`replayLog`, `tickOnce`, `clearBoard`):**
  Replay reads from a separate flat array `replayLog` (each `{ i, to }` edit in order), not `undoStack`. `undo()` trims the corresponding entries off the end of `replayLog` and `redo()` puts them back.
  - **Changing speed mid-replay:** `tickOnce()` schedules each step with `setTimeout` and reads `REPLAY_MS[speed]` on every tick, so clicking `2x` or `4x` during playback takes effect on the very next frame without resetting progress.
  - **Hitting Clear Board mid-replay:** `clearBoard()` checks `if (replaying)` and calls `stopReplay(true)`, which cancels the timer, unlocks the board, and restores all pixels from the `board[]` array (since replay only updates the DOM visually with `blitCell` and never overwrites `board[]`).

## How I built it

1. Built the 16×16 DOM grid with CSS Grid and a single set of delegated pointer listeners on `#board` (no Canvas for drawing).
2. Added drag painting with `strokeCache` so an entire drag stroke collapses into one Undo/Redo step.
3. Implemented Flood Fill, Eraser, custom color picker, `localStorage` auto-save, and the time-lapse replay engine with 1×/2×/4× speeds.
4. Added PNG export (using an offscreen canvas only on export), keyboard navigation, hover/selection highlights, and light/dark mode.

## Issues & bugs I ran into

- **Save PNG button not downloading:** `exportPng()` originally set `href` on `#export-png` and called `a.click()` on that same element, which re-triggered its own `ev.preventDefault()` click listener and canceled the download. Fixed it by creating a detached temporary `<a>` element for each export.
- **Keyboard navigation not responding:** Arrow keys only listened on `#board`, and clicking a cell prevented default focus, so pressing arrows right after opening the page or clicking a color swatch did nothing. Wired pointer clicks to focus the cell and added global arrow/Space/Delete handling.
- **Two highlight boxes & color clash:** Using the keyboard while the mouse rested on the grid left both `:hover` and `.cursor-cell` visible at once, and the blue highlight blended with blue pixels. Fixed it by toggling `.keyboard-nav` on keyboard vs mouse moves and switching to a dark+white double ring.
- **Replay blur & slow 4× speed:** Pixels briefly blurred during dark-mode replay and 4× felt sluggish on longer drawings; tightened the 4× step interval and kept grid cells sharp during playback.
