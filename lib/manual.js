// The defusal manual. This is the knowledge base for RAG.
// Each entry is one small section. The expert only gets the 3 sections
// closest to what the player said, so it can't make up rules.

export const MANUAL = [
  {
    id: 'general',
    title: 'General: how defusing works',
    text: 'A bomb has one or more modules: wires, a button, or a symbol keypad. Defuse every module to defuse the bomb. A wrong action gives a strike. Three strikes and the bomb explodes. Always ask the field agent to describe exactly what they see before giving an instruction.',
  },
  {
    id: 'wires-intro',
    title: 'Wires: reading the wires',
    text: 'The wires module has 3 to 6 wires stacked from top to bottom. Count wires from the top: the top wire is the first wire, the bottom wire is the last wire. Possible colours are red, blue, yellow, white and black. Only one wire should be cut. First ask how many wires there are and the colour of each wire from top to bottom, then use the section for that number of wires.',
  },
  {
    id: 'wires-3',
    title: 'Wires: exactly 3 wires',
    text: 'If there are exactly 3 wires, check these in order and use the first one that is true. 1) If all three wires are the same colour, cut the first wire. 2) If there is no red wire, cut the second wire. 3) If the first wire is blue, cut the last wire. 4) Otherwise, cut the last red wire.',
  },
  {
    id: 'wires-4',
    title: 'Wires: exactly 4 wires',
    text: 'If there are exactly 4 wires, check these in order and use the first one that is true. 1) If there are two or more yellow wires, cut the first yellow wire. 2) If the last wire is black, cut the second wire. 3) If there are no blue wires, cut the third wire. 4) Otherwise, cut the last blue wire.',
  },
  {
    id: 'wires-5',
    title: 'Wires: exactly 5 wires',
    text: 'If there are exactly 5 wires, check these in order and use the first one that is true. 1) If there is exactly one white wire, cut the white wire. 2) If the first wire and the last wire are the same colour, cut the fourth wire. 3) If there are more red wires than blue wires, cut the first red wire. 4) Otherwise, cut the third wire.',
  },
  {
    id: 'wires-6',
    title: 'Wires: exactly 6 wires',
    text: 'If there are exactly 6 wires, check these in order and use the first one that is true. 1) If there are no yellow wires, cut the fifth wire. 2) If there are three or more blue wires, cut the last blue wire. 3) If the second wire is red, cut the second wire. 4) Otherwise, cut the first wire.',
  },
  {
    id: 'button-press',
    title: 'Button: press or hold?',
    text: 'The button module has one big button with a colour (red, blue, yellow or white) and a word on it (ABORT, HOLD, PRESS or DETONATE). Check these in order and use the first one that is true. 1) Red button that says HOLD: quick press. 2) Button says ABORT: press and hold. 3) Blue button: press and hold. 4) Button says DETONATE: quick press. 5) Yellow button: press and hold. 6) Otherwise: quick press.',
  },
  {
    id: 'button-hold',
    title: 'Button: releasing a held button',
    text: 'When the button is held, a coloured light strip appears next to it. Release the button when the countdown timer shows a certain digit anywhere on it. Blue strip: release when the timer has a 4 in any position. Yellow strip: release when the timer has a 5 in any position. Any other strip colour (white or red): release when the timer has a 1 in any position.',
  },
  {
    id: 'keypad-intro',
    title: 'Symbol keypad: how to solve it',
    text: 'The keypad has 4 buttons, each with a symbol. Only one of the columns A, B, C or D below contains all 4 symbols. Find that column, then press the 4 buttons in the order the symbols appear in that column, from top to bottom. Ask the field agent to describe each symbol; they may describe it in their own words (for example "a horse" or "little flame").',
  },
  {
    id: 'keypad-col-A',
    title: 'Symbol keypad: column A',
    text: 'Column A, from top to bottom: star, moon (crescent), anchor, key, snake, bell, clover (four-leaf plant).',
  },
  {
    id: 'keypad-col-B',
    title: 'Symbol keypad: column B',
    text: 'Column B, from top to bottom: fire (flame), star, diamond (gem), umbrella, key, owl (bird), gear (cog).',
  },
  {
    id: 'keypad-col-C',
    title: 'Symbol keypad: column C',
    text: 'Column C, from top to bottom: scissors, music note, clover (four-leaf plant), diamond (gem), skull, lightning bolt, moon (crescent).',
  },
  {
    id: 'keypad-col-D',
    title: 'Symbol keypad: column D',
    text: 'Column D, from top to bottom: eye, lightning bolt, owl (bird), flag, anchor, music note, sun.',
  },
];
