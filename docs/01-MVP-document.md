# DEFUSE
Milestone 1, MVP Document
Harsh Nain | AI Hackathon, Term 3 | Solo | 11 December 2026

## What I'm building
I'm making a bomb defusal game for mobile, inspired by the party game *Keep Talking and Nobody Explodes*. In that game one friend looks at the bomb and the other reads the manual, and they have to talk to each other to defuse it. In my version, the friend with the manual is an AI.

So the player can see the bomb but has no manual. The AI has the manual but can't see the bomb. The player describes what's in front of them, the AI works out which rule applies, and together they try to defuse it before the timer ends.

- **Story:** you play a new recruit in a bomb disposal squad in India. There are three missions: a Metro station, a cricket stadium and finally Parliament.
- **Goal:** defuse every part (module) of the bomb before time runs out.
- **Player mode:** human vs AI. In the first two levels the AI is on your side. In level 3 it might be working against you (explained below).

## How one round works
1. Before each mission the AI gives a short briefing about where the bomb is.
2. The bomb shows up with a countdown timer.
3. The player describes what they see, either by typing or by tapping quick replies like "4 wires" or "last wire is yellow". Typing on a phone while a timer runs is annoying, so the quick replies matter.
4. The AI looks up the right rule in the manual and says what to do. If the description is unclear, it asks a question back.
5. The player taps the wire or button. The game code checks if that was the right move. The AI doesn't decide this.
6. A right move clears the module. A wrong move costs one strike.
7. After the bomb, the AI gives a short debrief on what went wrong and which rule should have been used.

## Levels
| Level | Where | Modules | Time | AI partner |
|---|---|---|---|---|
| 1 | Metro station | Wires | 3 min | "Veteran": calm, explains everything |
| 2 | Cricket stadium | Wires and a button | 2.5 min | "Rookie": nervous, short answers, sometimes you have to ask twice |
| 3 | Parliament | Wires, button and symbol keypad | 2 min | "Mole": mostly helpful but sometimes lies on purpose. You also only get 8 messages. |

The levels get harder because the AI partner changes, and also because the timer gets shorter. To keep level 3 fair there's a "Show rule" button. It costs 5 seconds and shows the actual manual text, so you can check if the Mole is lying.

## Lives, score and replay
- You get 3 strikes for the whole run. You lose if the time runs out or you hit 3 strikes. You win if you defuse the Parliament bomb.
- You get points for each module, plus extra for time left and for using fewer messages. Level 2 scores count double and level 3 triple.
- After a game you can restart, or replay any level you've unlocked. Your best score is saved and there's a leaderboard.
- Power-ups you can earn with a good score: freeze the timer for 10 seconds, an X-ray that lets the AI see one module, or an extra life.
- After each game there's a small feedback box (a rating and a comment).
- The first screen explains the story, rules and controls.

## Where the AI is used
1. **The bomb expert.** This is the main AI. It takes what the player says, finds the right part of the manual (RAG) and explains what to do.
2. **Personalities.** It's the same expert with a different prompt for each level (Veteran, Rookie, Mole). For the Mole, the game code decides when it's allowed to lie, so it isn't random on every message.
3. **AI director.** After each level it looks at how the player did (speed, mistakes, number of messages) and sets up the next bomb within limits I set: number of wires, which rule set, and timer. It returns JSON, and the code checks the values before using them. It also shows a line like "You're fast with wires, so I'm adding more."
4. **Mission briefings.** Short story text before each level.
5. **Debrief.** After each bomb it explains the mistakes and shows which manual rule applied.

One thing I decided early: the correct answer is always worked out by normal code, never by the AI. The AI only gives advice. That way, if Gemini gets something wrong, the game is still fair, and when testing I can compare what the AI said with the correct answer.

## How RAG fits in
The manual is my knowledge base. I'll split it into small sections, one per rule (for example: wires, 4 wires, what to do if the last wire is yellow). Each section gets an embedding and is stored in Supabase. When the player sends a message, I find the 2 or 3 closest sections and give only those to Gemini, with an instruction to answer only from them.

Without this the AI would probably make up rules. With it, every answer comes from the manual, and the "Show rule" button can show exactly which section it used.

## Why use AI here at all
Players describe the bomb in their own words, which are often messy ("the one with the red stripe", "there's like 4 wires"). A fixed script can't handle that well, but a language model can. The AI also sets the difficulty: a calm partner is easy, a rushed one is harder, and one that might lie is the hardest.

## Controls on mobile
Everything works with taps: cut wires, press buttons, choose symbols and pick quick replies. Typing is optional. It's designed for portrait mode.

## Tech
- Next.js, hosted on Vercel.
- Gemini API (key from Mesa), called from the server side so the key isn't exposed in the browser.
  - `gemini-3.8-flash` for the expert, personalities, briefings, director and debrief. I picked it because it's fast, and replies need to come quickly while the timer is running.
  - `gemini-embedding-2` for the embeddings.
  - If Flash is too slow in testing, I'll try a Flash-Lite model and note the change in my AI logic document.
- Supabase for the manual and its embeddings (pgvector), game logs (score, time, mistakes, chat), the leaderboard and feedback. The logs will also help with Milestone 4, where I need usage data from 10 users.

## Plan
| Milestone | Date | What should be done |
|---|---|---|
| M2 Component map | Sat 12 Dec | Diagram of the whole system |
| M3 First players | Mon 14 Dec | Playable game with all 3 levels, timer, strikes, score and the AI expert with RAG. Code on GitHub, 5 friends test it. |
| M4 Agent walkthrough | Tue 15 Dec | Personalities, director, debrief, logging, leaderboard and feedback. 10+ users, fix what they report. Loom video. |
| M5 Go live | Thu 17 Dec | Power-ups, polish, testing on different phones. AI logic doc and reflection doc. |
| Final | Fri 18 Dec | Last fixes from feedback, final docs |

## Things that could go wrong
- **The AI gives wrong advice.** The code still judges every move. I'll log what the AI said next to the correct answer and fix the prompt or the retrieval.
- **The AI is slow while the timer is running.** I'll pause the timer while waiting for a reply and keep replies short.
- **Too much for one person.** I'll build the core first (bomb, timer, expert with RAG) by Monday and add the rest after.
