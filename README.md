# BLAST ARENA

An arena brawler (bombs, punches and ring-outs) for the Mesa AI Hackathon (Term 3), built by Harsh Nain.

Throw bombs, throw punches and knock the AI bots off a floating arena. 3 levels, 3 lives, power-ups, a timer and a score to beat. Works on desktop (keyboard) and mobile (touch joystick + buttons).

Live: https://defuse-eta.vercel.app

## Where the AI is
- **AI bots** (`lib/game/engine.js`, `botAI`): every ~0.3s each bot decides what to do: dodge a bomb that's about to explode, grab a nearby power-up, punch if close, or throw a bomb aimed ahead of where you're running (with some error). It also keeps a preferred distance and steers away from the edge. Each bot type (Grunt, Bomber, Ninja, Boss) has different speed, range, aim and dodge skill.
- **AI director** (`lib/game/director.js`, also exposed at `app/api/director/route.js`): between rounds, bounded rules read how you played and nudge the bots' settings up or down within safe limits.
- **AI coach with RAG** (`app/api/coach/route.js`, `lib/coach.js`, `lib/playbook.js`): the round's counted stats are scored against a strategy playbook, the best 2–3 entries are retrieved, and a model (Gemini through OpenRouter) rephrases one into a short tip using only those entries. Every answer is checked against your stats; if there's no key, the call is slow, or the check fails, the verified playbook tip is shown and labelled as a fallback.

## Controls
- Keyboard: WASD / arrows to move, Space or J to throw a bomb, K or Shift to punch, P to pause.
- Phone: joystick on the left, 💣 and 👊 buttons on the right.

## Run it locally
1. `npm install`
2. Put `OPENROUTER_API_KEY=your-key` in `.env.local` (optional: the game works without it). See `.env.local.example`.
3. `npm run dev` and open http://localhost:3000
