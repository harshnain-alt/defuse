// Levels, bot types and the starting difficulty settings.

export const BLAST_R = 125; // explosion radius in arena units
// Fights use arenas this much bigger than the platform sizes below (fighters, reach and blasts stay the
// same size, so there is more room to move). Practice keeps the listed size.
export const ARENA_SCALE = 1.35;

export const BOT_TYPES = {
  grunt: { label: 'Grunt', blurb: 'Charges straight in and swings big padded gloves.', color: '#f39c12', speed: 185, hp: 100, r: 22, range: 0, throwChance: 0.25, dodge: 0.45, lead: 0.3, punchDmg: 11 },
  bomber: { label: 'Bomber', blurb: 'Keeps its distance and lobs bombs where you are heading.', color: '#e84393', speed: 170, hp: 90, r: 22, range: 280, throwChance: 0.85, dodge: 0.6, lead: 0.8, punchDmg: 9 },
  ninja: { label: 'Ninja', blurb: 'Very fast and dodges almost every bomb.', color: '#6c5ce7', speed: 265, hp: 80, r: 20, range: 150, throwChance: 0.45, dodge: 0.95, lead: 0.9, punchDmg: 12 },
  boss: { label: 'Boss', blurb: 'Throws three bombs at once and hits the hardest.', color: '#d63031', speed: 160, hp: 260, r: 34, range: 220, throwChance: 1, dodge: 0.7, lead: 1, punchDmg: 20, punchForce: 650, maxBombs: 3 },
};

// The player recruit (not in BOT_TYPES because it isn't a bot).
export const PLAYER = { label: 'Recruit', color: '#00d2a0', blurb: 'You. Teal courier jacket, broad visor.' };

export const LEVELS = [
  {
    n: 1, name: 'Training Yard', theme: 'yard', time: 120, platform: [1000, 680],
    story: 'Day one at Blast Academy: a rescue-training deck high over the tidal basin. Two practice bots are waiting. Knock them out or put them off the edge into the water.',
    bots: [{ type: 'grunt', name: 'Rusty' }, { type: 'bomber', name: 'Pinky' }],
  },
  {
    n: 2, name: 'Rooftop', theme: 'rooftop', time: 120, platform: [860, 600],
    story: 'A relay station on a tower roof at dusk. The arena is smaller and the bots are smarter. The open middle is fast; the lane behind the stairwell housing is covered. The ninja dodges almost everything, so trap it near the edge.',
    bots: [{ type: 'grunt', name: 'Bolt' }, { type: 'bomber', name: 'Sparky' }, { type: 'ninja', name: 'Shadow' }],
  },
  {
    n: 3, name: 'Volcano', theme: 'volcano', time: 150, platform: [920, 640],
    story: 'Final exam on a basalt test slab hanging inside a crater. Big Boom throws three bombs at a time and hits hard. Beat him and his crew to graduate.',
    bots: [{ type: 'boss', name: 'Big Boom' }, { type: 'bomber', name: 'Fuse' }, { type: 'ninja', name: 'Ghost' }],
  },
];

// The AI director changes these between levels.
export const START_SETTINGS = { botAccuracy: 0.55, botAggression: 0.6, botSpeed: 1, reaction: 0.3, powerupEvery: 7 };

export const SETTING_LIMITS = {
  botAccuracy: [0.2, 0.95],
  botAggression: [0.2, 1],
  botSpeed: [0.75, 1.3],
  reaction: [0.1, 0.5],
  powerupEvery: [4, 14],
};

export function clampSettings(s) {
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(SETTING_LIMITS)) {
    const v = Number(s?.[k]);
    out[k] = Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : START_SETTINGS[k];
  }
  return out;
}

export const POWERUPS = {
  triple: { icon: '💣', label: 'Triple bombs' },
  sticky: { icon: '🟢', label: 'Sticky bombs' },
  ice: { icon: '❄️', label: 'Ice bombs' },
  health: { icon: '❤️', label: 'Health' },
  shield: { icon: '🛡️', label: 'Shield' },
};
