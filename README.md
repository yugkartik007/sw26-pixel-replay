# PixelReplay

A 16x16 pixel art editor made with vanilla HTML, CSS, and JS (pure DOM grid, no Canvas for drawing). Supports click-and-drag painting, undo/redo, and a step-by-step replay of your drawing.

Live demo: https://yugkartik007.github.io/sw26-pixel-replay/

![Painting on the 16x16 grid](screenshots/painting.png)
![Time-lapse replay in progress](screenshots/replay.png)
![Dark mode](screenshots/darkmode.png)

Demo video: [Watch on YouTube](https://youtu.be/7iB7JE0Dod8) · [screenshots/demo.mov](screenshots/demo.mov)

## Features

- **16x16 grid:** Built with CSS Grid and a single set of delegated pointer listeners on `#board`. Works with click, drag, and stops cleanly if you release the mouse outside the grid.
- **Tools:** Color palette swatches, custom color picker, Eraser, and a Flood Fill bucket. You can also move around with arrow keys and paint with Space/Enter.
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
