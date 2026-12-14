# BLAST ARENA

A BombSquad-style arena brawler for the Mesa AI Hackathon (Term 3), built by Harsh Nain.

Throw bombs, throw punches and knock the AI bots off a floating arena. 3 levels, 3 lives, power-ups, a timer and a score to beat. Works on desktop (keyboard) and mobile (touch joystick + buttons).

Live: https://defuse-eta.vercel.app

## Where the AI is
- **AI bots** (`lib/game/engine.js`, `botAI`): every ~0.3s each bot decides what to do: dodge a bomb that's about to explode, grab a nearby power-up, punch if close, or throw a bomb aimed ahead of where you're running (with some error). It also keeps a preferred distance and steers away from the edge. Each bot type (Grunt, Bomber, Ninja, Boss) has different speed, range, aim and dodge skill.
- **AI director** (`app/api/director/route.js`): after each level, Gemini reads your stats and returns the bots' settings for the next level as JSON (aim, aggression, speed, reaction time, how often crates drop). The code clamps every value to safe limits. Without a key, a rule-based director does the same job.
- **AI coach with RAG** (`app/api/coach/route.js`, `lib/playbook.js`): your stats are turned into a description of what went wrong, the closest entries in a strategy playbook are retrieved (Gemini embeddings, or keyword matching without a key), and Gemini writes a short tip using only those entries.

## Controls
- Keyboard: WASD / arrows to move, Space or J to throw a bomb, K or Shift to punch, P to pause.
- Phone: joystick on the left, 💣 and 👊 buttons on the right.

## Run it locally
1. `npm install`
2. Put `GEMINI_API_KEY=your-key` in `.env.local` (optional: the game works without it).
3. `npm run dev` and open http://localhost:3000
