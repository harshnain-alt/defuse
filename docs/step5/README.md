# Step 5: arcade look and the first ring-out

Everything here was captured on 17 Dec 2026 on my Windows laptop, in the Claude desktop app's browser pane set to 844×390 (landscape phone size). I have not checked any of it on a real phone yet.

## What changed

**Fighters** (`lib/game/art.js`, `lib/game/engine.js`)
- The art is drawn about 1.3× the hitbox, with the feet on the true-size shadow. Hitboxes, reach and the fall boundary are unchanged. The fight camera margins are a little tighter, so the whole platform edge still shows.
- The recruit is compact, with a split visor and a cropped jacket, and scuffs the floor when pivoting on the lead foot.
- Rusty has a heavy upper body, one oversized rebuilt glove and a planted steel-toe lead boot, and dips his shoulder as he winds up.
- Pinky is narrow, with a tall equipment pack, and throws side-on.
- Labels are smaller. The player's label is placed first and never moves; a bot label that would overlap moves up a row or drops its name and keeps the health bar.
- `?names=off` hides every name, to check that the fighters read on their own.

**Miss, hit and ring-out** (`lib/game/fx.js`, new)
- A miss shows a swish and a puff of air at the end of the reach, with a light swish sound.
- A landed punch holds a full-reach contact pose for a beat and shows a directional impact mark. Chevrons run ahead of the fighter in the knockback direction, and the hit sound plays on the hit frame.
- A thrown bomb shows a dotted travel arc, a cross where it will land, and a faint ring at the true blast radius. The red danger circle is now a true circle of the real blast radius (it was a slightly flattened ellipse).
- A ring-out gets:
  - a burst at the exit point and an arrow showing which way they went out;
  - "RUSTY OUT · by <you>" (the credit goes to whoever last hit them within 3 s);
  - a flip-digit "OUT" scoreboard under the opponent count, with a clack sound;
  - a cheer, and the stand on that side jumps up.
  The player keeps control throughout.
- If you fall, the callout reads "YOU FELL · knocked off by …". A dashed line runs from where you went out to a pulsing "BACK IN 1.2" ring at the respawn point.
- A ring-out no longer gets a second KO pop and a second "RING OUT" text on top. The ring-out moment owns the effect.
- Mute silences all of the new sounds (they use the same audio buses). Reduced motion turns off screen shake, the crowd jumping (that stand lights up instead) and the scoreboard flap animation.

**Arenas** (`lib/game/arenas.js`, `lib/game/obstacles.js`)
- **Training Yard:**
  - The hurdle is a worn, stitched academy pad with yellow end caps, and arrows painted past both open ends.
  - Terraced bleachers with a crowd sit on both sides, with floodlight towers.
  - A ring-out wakes up the stand on that side.
- **Rooftop:**
  - A pale far skyline, the lit city, and lower neighbour roofs with AC boxes and antennas make the deck read as high up.
  - The west unit is now the stairwell housing, with a door and a green EXIT sign; its collision box is unchanged.
  - The railed route is painted CATWALK.
  - I removed the AC boxes that floated beside the deck, so nothing drawn at deck height is out of reach.
- **Volcano:**
  - A night match on a suspended steel deck hung on chains, with the lava glow below the drop.
  - The safe floor ends at a bright cool-white rim.
  - The floor, blockers and route markings use no orange or red, so those colours only mean lava or an incoming attack.
  - The middle lane is an open grate painted SHORTCUT, and the walled flank is painted COVERED.
  - When only one opponent is left, they get a white spotlight and a low two-note horn.
- Every solid object still uses the same rectangle for drawing, collision, cover and bot paths. `arenas-grayscale.jpg` shows the three arenas in grayscale; they are still easy to tell apart.

**First three seconds** (`app/ui.js`, `app/page.js`, `app/globals.css`)
- The home page now shows a close-cropped action loop with the real fighter art: Rusty winds up and swings, the recruit steps aside near the lip, and Pinky's bomb arcs across the back. The first frame (Rusty fully wound up) works as the poster. The name field, Play and AI Lab are still in the first viewport at 844×390.
- The fight intro now shows the level title and the feature's name only. The yellow rings pulse at the hurdle's two open ends for the first few seconds. The full rule is still on the level card.
- The keyboard guide in the corner fades once you have moved, thrown and punched. The full control list is now in the pause menu. Practice is unchanged.

**AI cues** (`lib/game/tactics.js`, `lib/game/engine.js`)
- When Pinky reaches a new angle or her throwing spot, she plants her feet, turns square to you and slows, then throws.
- Rusty leans hard into his flank route while he runs it.
- Combat tags now last 1.1 s (was 1.3 s). They hide while that bot is winding up, or when a bomb in the air is under them.
- The director, the RAG coach and the telemetry are untouched.

## Captures (all at 844×390, same camera scale)

| | Before | After |
|---|---|---|
| Home | `before/home-844x390.jpg` | `after/home-844x390.jpg` |
| Training Yard intro | `before/yard-fight-intro-844x390.jpg` | `after/yard-fight-intro-844x390.jpg` |
| Training Yard fight | `before/yard-fight-844x390.jpg` | `after/yard-fight-844x390.jpg` |
| Rooftop | | `after/rooftop-fight-844x390.jpg` |
| Volcano | | `after/volcano-fight-844x390.jpg` |
| All three in grayscale | | `after/arenas-grayscale.jpg` |

The "after" images come from the production build (`next start`).

## The clip

- `clip-yard-ringout-844x390.mp4`: Training Yard, about 10 s.
- `clip-yard-ringout-names-off-844x390.mp4`: the same frames with every name hidden.

What happens, in game time after the intro (about 1.1 s of level title and the hurdle-end cue comes first):
- **0–2.1 s:** I rush Pinky twice. At 2.4 s she backs off to throwing range. The game's AI log says "Pinky backed off to throwing range: you rushed her 2 times in 12 s." On my first take she also "moved for a clear angle" at 1.3 s, because the hurdle blocked her throw.
- **2.43 s:** I swing at Rusty from too far away. That's the miss.
- **2.9 s onwards:** The punches land, each pushing him further toward the top-right lip. One of Pinky's bombs lands near him too.
- **5.97 s:** He goes over. The burst, the arrow, "RUSTY OUT · by Recruit", the scoreboard flip and the right-hand stand all play while I keep moving. Pinky's next bomb goes off nearby at the same moment. That is the busiest frame of the clip, and my fighter, the lip and the bomb's danger circle all stay visible.

How I made it:
- The browser pane was not on screen while I worked, so the page only drew about one frame a second. A real-time screen recording was not possible.
- Instead, a script in the dev build stepped the game exactly 1/60 s at a time and saved every second step as a frame. 30 frames make one second of game time, so the clip plays at normal speed.
- The player's moves and punches came from that script, through the same input path as the keyboard.
- Before the action starts, it places the three fighters (Rusty starts near the right side) and seeds the random generator. The bots, physics and effects are the real game code; nothing in the fight itself is faked.
- The clip has no sound. You can't record Web Audio this way.

**Watching it:** I watched it with no sound and with names hidden. The miss, the hits and the knockback direction were clear. The first unclear moment was the ring-out. With names off, the callout said only "RING OUT", so nothing showed who did it. It also sat on top of my own fighter at the lip. I fixed both:
- With names hidden, the credit is now a dot in the striker's colour ("RING OUT · by ●").
- The callout lifts clear of the player when they stand where it would go.

The clip in this folder is the second take, recorded after the fix. `after/ringout-names-off-fixed-844x390.jpg` shows the fixed callout on its own.

## Frame times

What I tested: two production builds made the same way (`next build --webpack`, then `next start`), on the same laptop, in the same browser pane at 844×390. One is commit 811fec5, the version from before Step 5. The other is this Step 5 working tree. In each, a Training Yard fight was started, and a script called the game's own `update(1/60)` and `render()` 600 times (10 s of game time). It measured how long each step took. At step 150 it pushes a bot off the right edge, so the ring-out effects are inside the measured window in both builds. Three runs each:

| Build | Median per step | 95th percentile |
|---|---|---|
| Before (811fec5) | 0.7 / 0.6 / 0.6 ms | 1.4 / 1.1 / 0.9 ms |
| After (Step 5) | 0.9 / 0.7 / 0.8 ms | 1.8 / 1.4 / 1.6 ms |

So Step 5 adds roughly 0.1–0.2 ms per frame at the median and about 0.4 ms at the 95th percentile, against a 16.7 ms budget for 60 fps.

Both builds also had a few single slow steps (50 ms up to about 1.2 s). Those came from the browser pane being in the background and throttled while the script ran, not from the game, so I left them out.

Why not the normal frame-rate numbers? My first baseline (`before/frame-times.md`) was taken while the pane refreshed at 30 Hz. My first "after" reading came at 60 Hz with the pane visible: median 1.4 ms of game work per frame, frames 16.7 ms apart. Later the pane dropped to one frame a second. Comparing those readings would compare the pane, not the game, so the table above is the fair comparison.

This was a laptop, not a phone. A mid-range phone will be several times slower, but there is a lot of room under the frame budget.

## Still to check on a real phone
- Touch thumb room with the bigger fighters, on a real 6-inch phone held sideways.
- That the crowd and scoreboard sounds are not too loud through a phone speaker.
- Frame rate on a mid-range Android phone during a ring-out with two bombs out.
- The home page on an iPhone with a notch, to see that Play stays in the first screen.
