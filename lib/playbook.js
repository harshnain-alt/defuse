// Strategy playbook: the knowledge base the AI coach retrieves from (RAG).
// Every entry describes a mechanic that exists in the game. Each has a stable id, the round facts that
// make it apply, the observation it supports, and one move to practise. [BOMB], [PUNCH] and [MOVE]
// are replaced by the player's own controls (keyboard, touch or controller) when the tip is shown.
//
// f = round facts counted by the engine (see lib/coach.js for the list).

export const PLAYBOOK_VERSION = 'playbook-v3 (2026-12-20)';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const COVER_NAME = { yard: 'the padded barrier', rooftop: 'the stairwell housing or a cabinet', volcano: 'a rock or the flank wall' };

export const PLAYBOOK = [
  {
    id: 'edge-recovery',
    title: 'Recover from the edge',
    text: 'Most lost lives are ring-outs. Knockback is strongest close to a blast, so after you throw or get hit near the edge, walk back toward the centre before you attack again.',
    actions: ['centre', 'center', 'middle'],
    when: (f) => (f.lostAtEdge >= 1 ? 3 + f.lostAtEdge : 0),
    observe: (f) => (f.lostAtEdge === f.livesLost && f.livesLost >= 2
      ? `${f.livesLost === 2 ? 'Both' : `All ${f.livesLost}`} lost lives came at the edge.`
      : `${f.lostAtEdge} of your ${plural(f.livesLost, 'lost life', 'lost lives')} came at the edge.`),
    practice: (f) => (f.edgeLossAfterThrow >= 1
      ? 'After your next throw, move back toward the centre.'
      : 'When a hit pushes you outward, walk back toward the centre with [MOVE] before you attack.'),
  },
  {
    id: 'missed-throws',
    title: 'Lead your throws',
    text: 'A bomb lands after about half a second and then slides. Throw where the bot is walking, not where it stands. A bot walking toward you is the easiest hit.',
    actions: ['ahead', 'walking', 'lead', 'aim'],
    when: (f) => (f.throws >= 3 && f.throwHits / f.throws < 0.35 ? 2 + (1 - f.throwHits / f.throws) * 2 : 0),
    observe: (f) => `${f.throwHits} of your ${plural(f.throws, 'bomb', 'bombs')} hit a bot.`,
    practice: () => 'Aim one step ahead of where the bot is walking, then throw with [BOMB].',
  },
  {
    id: 'throw-into-cover',
    title: 'Throw from a clear angle',
    text: 'Objects stop bombs that are lower than their top. Throwing from right behind cover bounces the bomb back. Step past the end of the object first.',
    actions: ['step', 'end', 'past', 'clear'],
    when: (f) => (f.playerBombsBlocked >= 2 ? 2.5 + f.playerBombsBlocked * 0.2 : 0),
    observe: (f) => `${f.playerBombsBlocked} of your bombs bounced off cover.`,
    practice: () => 'Step past the end of the cover before you throw with [BOMB].',
  },
  {
    id: 'rush-ranged',
    title: 'Approaching a bomber',
    text: 'Bombers want throwing distance. Run straight at one and she backs off or ducks behind cover. Come in from the side and punch while she winds up a throw.',
    actions: ['side', 'angle', 'punch'],
    when: (f) => (f.opponents.includes('bomber') && f.rushes >= 2 ? 2 + Math.min(2, f.repositions) * 0.5 : 0),
    observe: (f) => `You ran straight at the bomber ${plural(f.rushes, 'time', 'times')}${f.repositions ? ` and she backed off ${plural(f.repositions, 'time', 'times')}` : ''}.`,
    practice: () => 'Approach the bomber from the side and [PUNCH] while she holds a bomb up.',
  },
  {
    id: 'close-range',
    title: 'Approaching a brawler',
    text: 'Grunts plant their feet and pull a glove back before they punch. That wind-up is your warning: step sideways out of reach, then punch back while the glove recovers.',
    actions: ['sideways', 'side', 'step', 'reach'],
    when: (f) => (f.opponents.includes('grunt') && (f.lostToPunches >= 1 || f.botPunchHits >= 3) ? 2 + f.lostToPunches + f.botPunchHits * 0.2 : 0),
    observe: (f) => (f.lostToPunches
      ? `Punches cost you ${plural(f.lostToPunches, 'life', 'lives')}.`
      : `Grunt punches landed on you ${plural(f.botPunchHits, 'time', 'times')}.`),
    practice: () => 'When a grunt plants and pulls a glove back, step sideways, then [PUNCH].',
  },
  {
    id: 'use-cover',
    title: 'Use cover against blasts',
    text: 'Objects marked as cover stop blast damage behind them. When a red circle appears, put cover between you and the bomb instead of only running away.',
    actions: ['cover', 'behind', 'between'],
    when: (f) => (f.hasCover && f.lostToBlasts >= 1 && f.coverSaves === 0 ? 2 + f.lostToBlasts : 0),
    observe: (f) => `Blasts cost you ${plural(f.lostToBlasts, 'life', 'lives')} and cover blocked none.`,
    practice: (f) => `When a red circle appears, put ${COVER_NAME[f.theme] || 'cover'} between you and the bomb.`,
  },
  {
    id: 'cover-flank',
    title: "Don't hide in one place",
    text: 'A grunt that sees you retreat behind the same object again and again starts walking round the far end. Switch ends or step out and fight before he arrives.',
    actions: ['switch', 'end', 'step out'],
    when: (f) => (f.flanks >= 1 ? 1.5 + f.flanks * 0.5 : 0),
    observe: (f) => `A grunt flanked you ${plural(f.flanks, 'time', 'times')} after you hid behind the same cover.`,
    practice: () => 'Switch ends of the cover each time, or step out and [PUNCH] first.',
  },
  {
    id: 'stairs-route',
    title: 'Take the covered flank',
    text: 'On the Rooftop the open middle is the fast way across but has no cover. The lane behind the stairwell housing on the left is longer: the housing stops throws and blasts, and the railing on its outer side stops ring-outs.',
    actions: ['flank', 'stairwell', 'railing', 'lane'],
    when: (f) => (f.theme === 'rooftop' && f.stairsVisits === 0 && f.lostAtEdge >= 1 ? 1.8 + f.lostAtEdge * 0.3 : 0),
    observe: (f) => `You never used the covered flank lane and fell off ${plural(f.lostAtEdge, 'time', 'times')}.`,
    practice: () => 'Go round through the lane behind the stairwell housing on the left: its railing stops ring-outs.',
  },
  {
    id: 'volcano-routes',
    title: 'Shortcut or flank',
    text: 'In the Volcano the middle lane is the fast route but has no cover. The walled flank on the right is longer, and its wall stops throws and blasts.',
    actions: ['flank', 'wall', 'lane'],
    when: (f) => (f.theme === 'volcano' && f.lostToBlasts >= 1 && f.laneTime >= 10 ? 2 + f.lostToBlasts * 0.5 : 0),
    observe: (f) => `You spent ${f.laneTime} s in the open middle lane and blasts cost ${plural(f.lostToBlasts, 'life', 'lives')}.`,
    practice: () => 'Cross the middle lane quickly, then fight from behind the flank wall.',
  },
  {
    id: 'pickups',
    title: 'Grab power-ups',
    text: 'Crates drop every few seconds and bots go for them too. A shield blocks 50 damage, health gives back 50, and triple bombs let you have three out at once.',
    actions: ['crate', 'grab', 'pick'],
    when: (f) => (!f.lab && f.pickups === 0 && f.elapsed >= 40 && f.livesLost >= 1 ? 1.2 : 0),
    observe: (f) => `You took no crates in ${Math.round(f.elapsed)} s.`,
    practice: () => 'Grab the next crate that lands near you: a shield or health can save a life.',
  },
  {
    id: 'ninja',
    title: 'Beating the ninja',
    text: 'The ninja dodges almost every bomb. Corner it near the edge with punches, or throw two bombs so it dodges into the second.',
    actions: ['punch', 'corner', 'edge'],
    when: (f) => (f.opponents.includes('ninja') && !f.won ? 1 : 0),
    observe: () => 'The ninja dodges most single bombs.',
    practice: () => 'Corner the ninja near an edge and [PUNCH] instead of throwing.',
  },
  {
    id: 'boss',
    title: 'Beating Big Boom',
    text: 'Big Boom throws three bombs at a time and punches very hard. Clear his helpers first, then stay at medium distance and keep moving.',
    actions: ['helpers', 'moving', 'distance'],
    when: (f) => (f.opponents.includes('boss') && !f.won ? 1.2 : 0),
    observe: () => 'Big Boom throws three bombs at once.',
    practice: () => 'Knock out his helpers first, then keep moving at medium distance.',
  },
  {
    id: 'basics',
    title: 'Basics',
    text: 'Keep moving, stay near the middle, and watch for the ! above a bot: it is about to punch or throw.',
    actions: ['moving', 'middle', '!'],
    when: () => 0.4,
    observe: (f) => (f.elapsed < 20 ? `The round lasted ${Math.round(f.elapsed)} s, so there is not much to go on yet.` : 'No single problem stood out this round.'),
    practice: () => 'Keep moving near the middle and dodge when a ! appears over a bot.',
  },
];
