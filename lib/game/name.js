// The player's display name: local to this device, shown on the nameplate, briefing and results.
// It is never sent to the server, the coach prompt or the director.
export const DEFAULT_NAME = 'Recruit';
export const NAME_MAX = 12; // visible characters (graphemes), so emoji and accented names count as one each
const KEY = 'blast-name';

// Control, zero-width space, direction marks, line separators and bidi overrides are removed.
// Joiners (0x200c, 0x200d) stay: emoji sequences and many scripts need them.
const HIDDEN_RANGES = [[0x0, 0x1f], [0x7f, 0x9f], [0x200b, 0x200b], [0x200e, 0x200f], [0x2028, 0x202e], [0x2066, 0x2069], [0xfeff, 0xfeff]];
const isHidden = (ch) => {
  const c = ch.codePointAt(0);
  return HIDDEN_RANGES.some(([a, b]) => c >= a && c <= b);
};

export function graphemes(s) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment);
  return Array.from(s);
}

// Collapse runs of whitespace, drop hidden characters, cap the visible length.
// forDisplay trims both ends; while typing only leading space is dropped so a space between words can be typed.
export function cleanName(raw, { forDisplay = true } = {}) {
  let s = Array.from(String(raw ?? '')).map((ch) => (ch === '\t' || ch === '\n' || ch === '\r' ? ' ' : ch)).filter((ch) => !isHidden(ch)).join('');
  s = s.replace(/\s+/g, ' ');
  s = forDisplay ? s.trim() : s.replace(/^\s+/, '');
  const g = graphemes(s);
  if (g.length > NAME_MAX) s = g.slice(0, NAME_MAX).join('');
  return s;
}

export function loadName() {
  try {
    return cleanName(localStorage.getItem(KEY) || '') || DEFAULT_NAME;
  } catch {
    return DEFAULT_NAME;
  }
}

export function saveName(name) {
  const n = cleanName(name) || DEFAULT_NAME;
  try {
    localStorage.setItem(KEY, n);
  } catch {
    /* private mode: keep it for this visit only */
  }
  return n;
}
