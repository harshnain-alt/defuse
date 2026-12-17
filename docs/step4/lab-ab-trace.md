# AI Lab: same arena, two play styles (recorded in the real UI)

Recorded 2026-12-17 on the dev build at 844×390 (landscape phone size, emulated).
The arena is the Training Yard with the padded hurdle, against Rusty (grunt) and Pinky (bomber). Seed 4242, the same start positions and 30 s per run.
Input went in as keyboard events through the game's own input manager. A small test script pressed the arrow keys, Space and K, steering from where the fighters were on screen. Bots read only their delayed view of the player, never the keys.

| | Run A: rush Pinky | Run B: hold behind the hurdle |
|---|---|---|
| Rushes at Pinky (her count) | 9 | 4 |
| Retreats behind the hurdle (Rusty's count) | 0 | 5 |
| Pinky backed off / ducked behind cover | 3 | 1 |
| Pinky stood her ground | 1 | 0 |
| Pinky moved for a clear angle | 0 | 4 |
| Rusty took the open flank | 0 | 4 |

Rusty never flanked in A and Pinky never hunted for an angle. In B, Rusty went round the far end of the hurdle 4 times and Pinky moved for a clear throw 4 times.

## Run A decisions (saw → chose)
- 2.9s Pinky saw: You rushed Pinky (running at her 232 units/s), rush 2 in 12 s.
- 3.2s Pinky chose: **backed off to throwing range**: you rushed her 2 times in 12 s.
- 7.4s Pinky saw: You rushed Pinky (running at her 234 units/s), rush 3 in 12 s.
- 7.8s Pinky chose: **backed off to throwing range**: you rushed her 3 times in 12 s.
- 15s Pinky chose: **repositioned behind the hurdle**: you rushed her 2 times in 12 s.
- 19.2s Pinky chose: **stood her ground this time** (rushed 4 times; backing off is a 70% choice).

## Run B decisions (saw → chose)
- 3.8s Pinky chose: **moved for a clear angle**: the hurdle blocked her throw 1 time in 12 s.
- 8.7s Rusty saw: You retreated behind the hurdle from Rusty, 2 times in 20 s.
- 8.8s Rusty chose: **took the open flank around the hurdle**: you retreated behind it 2 times in 20 s.
- 11.9s Pinky chose: **backed off to throwing range**: you rushed her 2 times in 12 s.
- 14.7s Rusty chose: **took the open flank around the hurdle**: you retreated behind it 3 times in 20 s.
- 22.5s Rusty chose: **took the open flank around the hurdle**: you retreated behind it 4 times in 20 s.
- 25.4s Pinky result: Pinky's bomb bounced off the hurdle.
- 29.4s Rusty chose: **took the open flank around the hurdle**: you retreated behind it 3 times in 20 s.
- 29.7s Pinky chose: **moved for a clear angle**: the hurdle blocked her throw 2 times in 12 s.

Counts in the log are for a sliding window (12 s for rushes, 20 s for retreats), so a count can go down between two lines as older events drop out.

## Full logs
### Run A
```
1s Pinky saw: You rushed Pinky (running at her 225 units/s), rush 1 in 12 s.
1.5s Rusty result: Rusty's punch missed: you were out of reach.
2.9s Pinky saw: You rushed Pinky (running at her 232 units/s), rush 2 in 12 s.
3.2s Pinky chose: Pinky backed off to throwing range: you rushed her 2 times in 12 s.
3.5s Pinky result: Pinky's bomb missed you.
4.9s Pinky result: Pinky was rung out and drops back in.
7.4s Pinky saw: You rushed Pinky (running at her 234 units/s), rush 3 in 12 s.
7.8s Pinky chose: Pinky backed off to throwing range: you rushed her 3 times in 12 s.
9.1s Pinky result: Pinky's bomb missed you.
9.2s Rusty result: Rusty's bomb missed you.
10.6s Pinky result: Pinky was rung out and drops back in.
13.1s Pinky saw: You rushed Pinky (running at her 240 units/s), rush 3 in 12 s.
13.6s Rusty result: Rusty's punch missed: you were out of reach.
15s Pinky chose: Pinky repositioned behind the hurdle: you rushed her 2 times in 12 s.
15s Pinky result: Pinky's bomb missed you.
15.7s Pinky saw: You rushed Pinky (running at her 233 units/s), rush 3 in 12 s.
16.6s Rusty result: Rusty's bomb missed you.
16.7s Pinky result: Pinky was rung out and drops back in.
18.9s Pinky saw: You rushed Pinky (running at her 242 units/s), rush 4 in 12 s.
19.2s Pinky chose: Pinky stood her ground this time (rushed 4 times; backing off is a 70% choice).
19.6s Rusty result: Rusty's punch missed: you were out of reach.
21.3s Pinky result: Pinky was rung out and drops back in.
21.7s Pinky result: Pinky's bomb missed you.
23.7s Pinky saw: You rushed Pinky (running at her 234 units/s), rush 4 in 12 s.
24.3s Rusty result: Rusty's punch missed: you were out of reach.
25.1s Pinky saw: You rushed Pinky (running at her 228 units/s), rush 5 in 12 s.
25.8s Pinky result: Pinky's bomb missed you.
27.5s Pinky result: Pinky was rung out and drops back in.
28.1s Rusty result: Rusty's bomb missed you.
29.9s Pinky saw: You rushed Pinky (running at her 240 units/s), rush 4 in 12 s.
```
### Run B
```
1.8s Rusty result: Rusty's punch landed on you.
2.6s Pinky saw: You rushed Pinky (running at her 155 units/s), rush 1 in 12 s.
3.5s Pinky result: Pinky's bomb missed you.
3.8s Pinky chose: Pinky moved for a clear angle: the hurdle blocked her throw 1 time in 12 s.
4.5s Rusty saw: You retreated behind the hurdle from Rusty, 1 time in 20 s.
5.3s Rusty result: Rusty's bomb missed you.
7.6s Pinky result: Pinky's bomb hit you.
8.6s Pinky chose: Pinky moved for a clear angle: the hurdle blocked her throw 2 times in 12 s.
8.6s Rusty result: Rusty's bomb missed you.
8.7s Rusty saw: You retreated behind the hurdle from Rusty, 2 times in 20 s.
8.8s Rusty chose: Rusty took the open flank around the hurdle: you retreated behind it 2 times in 20 s.
11.8s Pinky saw: You rushed Pinky (running at her 243 units/s), rush 2 in 12 s.
11.9s Pinky chose: Pinky backed off to throwing range: you rushed her 2 times in 12 s.
12s Pinky result: Pinky's bomb missed you.
14.4s Rusty saw: You retreated behind the hurdle from Rusty, 3 times in 20 s.
14.6s Pinky result: Pinky's bomb missed you.
14.7s Rusty chose: Rusty took the open flank around the hurdle: you retreated behind it 3 times in 20 s.
17.9s Pinky result: Pinky's bomb missed you.
20.3s Pinky result: Pinky's bomb missed you.
21.2s Pinky chose: Pinky moved for a clear angle: the hurdle blocked her throw 1 time in 12 s.
22.3s Rusty saw: You retreated behind the hurdle from Rusty, 4 times in 20 s.
22.5s Rusty chose: Rusty took the open flank around the hurdle: you retreated behind it 4 times in 20 s.
22.8s Pinky saw: You rushed Pinky (running at her 238 units/s), rush 2 in 12 s.
24s Pinky result: Pinky's bomb missed you.
25.4s Pinky result: Pinky's bomb bounced off the hurdle.
26.8s Pinky result: Pinky's bomb missed you.
27.3s Rusty saw: You retreated behind the hurdle from Rusty, 4 times in 20 s.
27.8s Pinky saw: You rushed Pinky (running at her 247 units/s), rush 2 in 12 s.
29.4s Rusty chose: Rusty took the open flank around the hurdle: you retreated behind it 3 times in 20 s.
29.6s Pinky result: Pinky's bomb missed you.
29.7s Pinky chose: Pinky moved for a clear angle: the hurdle blocked her throw 2 times in 12 s.
```
