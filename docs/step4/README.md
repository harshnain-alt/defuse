# Step 4 evidence: the game reacts to how you play

Everything here was recorded on 17 Dec 2026 from the dev or production build on my laptop, in a browser set to phone sizes (844×390 and 667×375 landscape). I have not tested it on a real phone yet.

## 1. Same arena, two play styles (AI Lab)
Full logs: [lab-ab-trace.md](lab-ab-trace.md). Screenshots: `lab-runA-pinky-backs-off-844x390.jpg`, `lab-compare-844x390.jpg`.

Training Yard, Rusty and Pinky, seed 4242, 30 s each:

| | Run A: rush Pinky | Run B: hold behind the hurdle |
|---|---|---|
| Rushes Pinky saw | 9 | 4 |
| Retreats Rusty saw | 0 | 5 |
| Pinky backed off or ducked behind cover | 3 | 1 |
| Pinky moved for a clear angle | 0 | 4 |
| Rusty took the open flank | 0 | 4 |

One line from each:
- A, 3.2 s: "Pinky backed off to throwing range: you rushed her 2 times in 12 s."
- B, 8.8 s: "Rusty took the open flank around the hurdle: you retreated behind it 2 times in 20 s."

## 2. Director adjustment from a real round
Screenshots: `results-director-coach-844x390.jpg`, `how-the-ai-reacted-844x390.jpg`.

- **Round 1, Training Yard (lost after 32 s).** Lost 3 lives: 2 at the edge and 1 to a blast. Under pressure 65% of the time. No bombs thrown, so accuracy shows as n/a, not 0%.
  - Change: enemy wind-up 0.46 s → 0.50 s.
  - Takes effect: round 2, a Training Yard retry. The round 2 briefing said "This round: enemy wind-up 0.50 s", and the engine's settings read 0.50.
- **Round 2 (neutral case).** I walked off the edge 3 times in 12 s. Result: "Round lasted 12 s, under 20 s: too little evidence to change anything." No change.

## 3. Coach trace
On that same round 1, the coach's facts were: lost 3 lives, 2 at the edge, 32 s, no throws.
- It retrieved `edge-recovery`, `close-range` and `use-cover`, and used `edge-recovery`.
- Observation: "2 of your 3 lost lives came at the edge."
- Tip: "When a hit pushes you outward, walk back toward the centre with [MOVE] before you attack." I reworded this after the run, because the old wording read badly once [MOVE] was swapped for the keys.
- Status: fallback (no model key). It is labelled "playbook tip (fallback: no model key)".

The 12 s round got the modest tip from `basics`: "The round lasted 12 s, so there is not much to go on yet."

The API with the example facts (2 lives, both at the edge, one right after a throw) returns:
`fallback no-key edge-recovery | Both lost lives came at the edge. | After your next throw, move back toward the centre.`

## 4. Tests run
- **Geometry, all 3 arenas.** Every floor point is reachable from every spawn. No crate lands inside or behind blocked ground. No spawn is inside cover. 60 s fights show 0 frames of a fighter overlapping an object.
- **Coach.** 29/29 pass:
  - retrieval for edge, missed throws, rushing a ranged bot, a close-range bot, cover, stairs, volcano routes and pickups;
  - thin rounds and the no-throw case;
  - rejecting a wrong source ID, an invented number, a raw key name, a tip over 30 words, and a tip not taken from the passage.
- **Director.** 11/11 pass:
  - three distinct base levels;
  - longer wind-up after a loss, shorter after a clean win;
  - neutral cases (short round, fair win);
  - the same round ID applied twice changes nothing;
  - 10 losses or 10 wins stay inside each level's range;
  - level 3 at its easiest is still harder than level 1 at its hardest.
- **HTTP.** Malformed JSON gives 400 on both `/api/coach` and `/api/director`, on dev and production. Bad facts give 400 too.
- **Name.**
  - Spaces collapse and are trimmed. Emoji and Devanagari stay intact. It caps at 12 visible characters.
  - Hidden control and direction characters are removed.
  - It is remembered after a reload. Enter starts the game. Up and Down leave the box. Typing M doesn't mute.
- **Production build** passes. The production page has no console errors.

## 5. Not verified
- A live Gemini call. There is no key yet, so every coach answer above is the labelled fallback.
- A real phone. All phone checks were browser emulation.
- A real gamepad. The name box is focusable through the same menu navigation, and the default name needs no typing, but I did not test with a controller this step.
- The lab runs were driven by a small script sending keyboard events, not by me playing by hand.

## 6. Judge demo script (about 80 s)
1. **0–5 s.** On the home screen, type a name in "What should we call you?" and point at the nameplate updating. Then tap **🧪 AI Lab**.
2. **5–35 s.** Tap **Run A: rush Pinky**. Run straight at the pink bomber and keep punching (K or 👊). Within a few seconds she shows **BACK OFF** or **COVER** and walks a dashed route away. Pause (P or ⏸) and tap **End run, compare**.
3. **35–65 s.** Tap **Run B: hold behind the hurdle**. Stand behind the blue hurdle and keep it between you and Rusty, switching ends as he comes. After two retreats he shows **FLANK** and walks round the far end. Pinky shows **NEW ANGLE**. End the run.
4. **65–80 s.** Scroll the comparison. Point at "What the bots chose": Pinky backed off in A, and Rusty flanked and Pinky moved for an angle in B. Then point at one line of the decision trace, which shows what the bot saw, what it chose and what happened.
5. **If asked about difficulty and coaching.** Open **How the AI reacted** from the results of a finished round. It shows the director's old → new wind-up and the round it applies to, and the coach's fact, passage ID and tip with live or fallback status. If that round was played before the demo, the view says "Recorded earlier at …".
