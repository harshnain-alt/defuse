# DEFUSE

A mobile bomb-defusal game for the Mesa AI Hackathon (Term 3), built by Harsh Nain.

You can see the bomb but you don't have the manual. Your AI partner has the manual but can't see the bomb. You describe what you see, and the AI looks up the right rule and tells you what to do before the timer runs out.

## How it works
- `lib/bomb.js`: builds each bomb and works out the correct answer (the rule engine). The AI never decides if a move is right.
- `lib/manual.js`: the defusal manual, split into small sections. This is the knowledge base for RAG.
- `app/api/expert/route.js`: the AI expert. It embeds the player's message with Gemini, finds the closest manual sections, and asks Gemini Flash to answer using only those sections, in the persona for the level (Veteran, Rookie or Mole).
- `app/page.js`: the game screens, timer, strikes, score and chat.

## Run it locally
1. `npm install`
2. Copy `.env.local.example` to `.env.local` and paste your Gemini API key.
3. `npm run dev` and open http://localhost:3000
