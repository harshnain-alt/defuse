// Private two-player rooms over Supabase Realtime: broadcast for messages, presence for who is in the
// room. No database table is used. Supabase only relays; the host's browser is the authority.
//
// Needs two public client values (Vercel: Production and Preview, and .env.local for local runs):
//   NEXT_PUBLIC_SUPABASE_URL              e.g. https://<project>.supabase.co
//   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY  the project's publishable key (sb_publishable_...)
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const netReady = () => !!(URL_ && KEY);

let client = null;
function sb() {
  if (!client) client = createClient(URL_, KEY, { auth: { persistSession: false }, realtime: { params: { eventsPerSecond: 60 } } });
  return client;
}

// Codes avoid look-alike letters and digits (no 0/O, 1/I/L).
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newCode() {
  const a = new Uint32Array(5);
  crypto.getRandomValues(a);
  return [...a].map((n) => ALPHA[n % ALPHA.length]).join('');
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[01OIL]/g, '').slice(0, 5);

// One id per tab and room, kept across a reload, so a reconnecting player is recognised as the same player.
export function playerId(code) {
  const k = `blast-pid-${code}`;
  let id = sessionStorage.getItem(k);
  if (!id) {
    id = `p${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(k, id);
  }
  return id;
}

// ?netlag=300 delays every message both ways (debug: a slow connection on one machine).
function lagMs() {
  const v = Number(new URLSearchParams(window.location.search).get('netlag') || 0);
  return Number.isFinite(v) ? Math.max(0, Math.min(2000, v)) : 0;
}

export class Room {
  constructor({ code, role, name }) {
    this.code = code;
    this.role = role; // 'host' | 'guest'
    this.pid = playerId(code);
    this.name = name;
    this.me = { pid: this.pid, name, role, ready: false, practiced: false, device: 'keyboard' };
    this.handlers = {};
    this.members = {}; // pid -> presence of everyone in the room now
    this.lag = lagMs();
    this.status = 'connecting';
    this.closed = false;
  }

  // Returns a function that removes the handler.
  on(event, fn) {
    (this.handlers[event] ||= []).push(fn);
    return () => { this.handlers[event] = (this.handlers[event] || []).filter((h) => h !== fn); };
  }

  fire(event, data) {
    for (const fn of this.handlers[event] || []) fn(data);
  }

  async open() {
    // The client hands back an existing channel for the same topic, so close any left over first.
    for (const old of sb().getChannels().filter((c) => c.topic === `realtime:blast-${this.code}`)) await sb().removeChannel(old);
    if (process.env.NODE_ENV !== 'production') { window.__room = this; window.__sb = sb(); } // dev-only handles for automated checks
    const ch = sb().channel(`blast-${this.code}`, { config: { broadcast: { self: false, ack: false }, presence: { key: this.pid } } });
    this.ch = ch;
    for (const ev of ['roster', 'start', 'snap', 'in', 'result', 'bye', 'ping', 'pong', 'full']) {
      ch.on('broadcast', { event: ev }, ({ payload }) => {
        if (this.closed) return;
        const go = () => this.fire(ev, payload);
        if (this.lag) setTimeout(go, this.lag / 2); else go();
      });
    }
    ch.on('presence', { event: 'sync' }, () => {
      const st = ch.presenceState();
      const m = {};
      for (const [k, arr] of Object.entries(st)) if (arr?.length) m[k] = arr[arr.length - 1];
      const before = this.members;
      this.members = m;
      for (const k of Object.keys(m)) if (!before[k]) this.fire('join', m[k]);
      for (const k of Object.keys(before)) if (!m[k]) this.fire('leave', before[k]);
      this.fire('members', m);
    });
    let first = true;
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout')), 12000);
      ch.subscribe((s) => {
        // Every later SUBSCRIBED is the channel rejoining after a dropped connection (a phone back from
        // another app, a network change). Presence does not survive that: announce ourselves again, or
        // the other player sees us as gone.
        if (s === 'SUBSCRIBED' && !first) { if (!this.closed) { this.track().catch(() => {}); this.fire('status', 'open'); } return; }
        if (s === 'SUBSCRIBED') { first = false; clearTimeout(t); resolve(); }
        if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') { clearTimeout(t); reject(new Error(s)); }
        if (s === 'CLOSED' && !this.closed) this.fire('status', 'closed');
      });
    });
    this.status = 'open';
    await this.track();
    return this;
  }

  async track(patch = {}) {
    Object.assign(this.me, patch);
    if (this.ch && !this.closed) await this.ch.track({ ...this.me, at: Date.now() });
  }

  // Back in front after the phone switched apps or slept: the socket may be dead without knowing it yet
  // (it would only notice at the next missed heartbeat, up to ~30 s later). fresh = reconnect at once;
  // the channel rejoins by itself and the SUBSCRIBED handler above re-announces us.
  resume({ fresh = false } = {}) {
    if (this.closed || !this.ch) return;
    const rt = sb().realtime;
    if (fresh || !rt.isConnected()) { rt.disconnect(); rt.connect(); } else this.track().catch(() => {});
  }

  send(event, payload) {
    if (!this.ch || this.closed) return;
    const go = () => this.ch.send({ type: 'broadcast', event, payload });
    if (this.lag) setTimeout(go, this.lag / 2); else go();
  }

  hostPresent() {
    return Object.values(this.members).some((m) => m.role === 'host');
  }

  // bye = true: the player chose to leave (the other side ends it at once). A closing or reloading tab
  // passes false: it only drops out of presence, so the host holds the round for a reconnect.
  async leave(bye = true) {
    if (this.closed) return;
    this.closed = true;
    if (bye) try { await this.ch?.send({ type: 'broadcast', event: 'bye', payload: { pid: this.pid, role: this.role } }); } catch { /* best effort */ }
    try { await this.ch?.untrack(); } catch { /* already gone */ }
    try { await sb().removeChannel(this.ch); } catch { /* already gone */ }
  }
}
