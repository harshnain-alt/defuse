# Baseline frame times (before Step 5)

Production build of commit 811fec5 (`next start`), Training Yard fight, viewport emulated at 844×390 in the Claude desktop app's browser pane on my Windows laptop. Sampled for 8 s, starting about 3 s into the fight.

- Game loop work per frame: median 1.8 ms, p95 2.8 ms, max 3.9 ms
- Frame interval: median 33.3 ms (the pane was refreshing at 30 Hz, so this is the pane's refresh rate, not the game)

Work time is measured as the time between the frame's start and a later requestAnimationFrame callback in the same frame, so it covers the game's update and render.
