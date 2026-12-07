// The condo owners' hub data: one private document (`hub.json` in the FHCONDOS bucket) holding
// the community's notices, upkeep calendar, projects, documents and contacts.
//
// Pure functions only (no R2, no Request) so the shape rules and the date maths can be unit-tested
// directly. This file exports helpers only (no onRequest*), so Pages doesn't turn it into a route.

export const KINDS = ["meeting", "payment", "inspection", "maintenance", "filing", "other"] as const;
export const REPEATS = ["none", "monthly", "quarterly", "yearly"] as const;
export const STATUSES = ["planned", "underway", "onhold", "done"] as const;

export type Kind = (typeof KINDS)[number];
export type Repeat = (typeof REPEATS)[number];
export type ProjectStatus = (typeof STATUSES)[number];

// Bounded: the whole document is rewritten on every save, so an unbounded field would make
// every edit slower forever (and the page loads all of it).
const MAX = {
  items: 500,
  id: 40,
  title: 140,
  short: 160,
  body: 4000,
  url: 500,
  intro: 2000,
};

export type Upkeep = {
  id: string;
  title: string;
  kind: Kind;
  due: string; // YYYY-MM-DD, or "" when nothing is scheduled yet
  repeat: Repeat;
  owner: string; // who is responsible
  notes: string;
  lastDone: string; // YYYY-MM-DD
};
export type Notice = { id: string; title: string; body: string; date: string; pinned: boolean };
export type Project = {
  id: string;
  title: string;
  status: ProjectStatus;
  owner: string;
  next: string; // the next step, in words
  due: string;
  notes: string;
};
// A document is either an uploaded file (kept in the private bucket under files/<id>) or a link
// to somewhere else. `file` is the page's record of the upload; the bytes are served by the API.
export type DocFile = { name: string; size: number; type: string };
export type DocLink = { id: string; title: string; url: string; category: string; file: DocFile | null };
export type Contact = { id: string; name: string; role: string; phone: string; email: string; notes: string };
export type Settings = { name: string; intro: string };
export type Hub = {
  version: 1;
  settings: Settings;
  notices: Notice[];
  upkeep: Upkeep[];
  projects: Project[];
  docs: DocLink[];
  contacts: Contact[];
};

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isId(v: unknown): v is string {
  return typeof v === "string" && v.length <= MAX.id && ID_RE.test(v);
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function date(v: unknown): string {
  return isDate(v) ? v : "";
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

// Links go straight into an href on the page, so only web links and site-relative paths survive
// (a `javascript:` URL in a document link would run in an owner's browser).
export function safeUrl(v: unknown): string {
  const s = str(v, MAX.url);
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  return "";
}

export function normalizeFile(v: unknown): DocFile | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const f = v as Record<string, unknown>;
  const name = str(f.name, 200);
  const size = typeof f.size === "number" && Number.isFinite(f.size) && f.size >= 0 ? Math.floor(f.size) : 0;
  if (!name) return null;
  return { name, size, type: str(f.type, 100) };
}

// Types a browser may show inside the page (everything else downloads). Never HTML or SVG:
// an uploaded page opened inline would run on the hub's own origin.
export const INLINE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"]);

// The name a download is saved under: no path pieces, quotes or control characters.
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/]/g, "_")
    .replace(/[\u0000-\u001f\u007f"]/g, "")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 200);
  return cleaned || "document";
}

function list<T extends { id: string }>(v: unknown, each: (item: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(v)) return [];
  const out: T[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (out.length >= MAX.items) break;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = each(raw as Record<string, unknown>);
    if (!item || !isId(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function emptyHub(): Hub {
  return {
    version: 1,
    settings: { name: "Condo Owners Hub", intro: "" },
    notices: [],
    upkeep: [],
    projects: [],
    docs: [],
    contacts: [],
  };
}

// Accepts whatever the page sent and returns a clean Hub, or null if it isn't a hub at all.
export function normalizeHub(input: unknown): Hub | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const s = (o.settings && typeof o.settings === "object" ? o.settings : {}) as Record<string, unknown>;
  return {
    version: 1,
    settings: {
      name: str(s.name, MAX.title) || "Condo Owners Hub",
      intro: str(s.intro, MAX.intro),
    },
    notices: list(o.notices, (n) => {
      const title = str(n.title, MAX.title);
      if (!title) return null;
      return { id: String(n.id ?? ""), title, body: str(n.body, MAX.body), date: date(n.date), pinned: n.pinned === true };
    }),
    upkeep: list(o.upkeep, (u) => {
      const title = str(u.title, MAX.title);
      if (!title) return null;
      return {
        id: String(u.id ?? ""),
        title,
        kind: pick(u.kind, KINDS, "other"),
        due: date(u.due),
        repeat: pick(u.repeat, REPEATS, "none"),
        owner: str(u.owner, MAX.short),
        notes: str(u.notes, MAX.body),
        lastDone: date(u.lastDone),
      };
    }),
    projects: list(o.projects, (p) => {
      const title = str(p.title, MAX.title);
      if (!title) return null;
      return {
        id: String(p.id ?? ""),
        title,
        status: pick(p.status, STATUSES, "planned"),
        owner: str(p.owner, MAX.short),
        next: str(p.next, MAX.short),
        due: date(p.due),
        notes: str(p.notes, MAX.body),
      };
    }),
    docs: list(o.docs, (d) => {
      const title = str(d.title, MAX.title);
      const url = safeUrl(d.url);
      const file = normalizeFile(d.file);
      if (!title || (!url && !file)) return null;
      return { id: String(d.id ?? ""), title, url: file ? "" : url, category: str(d.category, MAX.short), file };
    }),
    contacts: list(o.contacts, (c) => {
      const name = str(c.name, MAX.title);
      if (!name) return null;
      return {
        id: String(c.id ?? ""),
        name,
        role: str(c.role, MAX.short),
        phone: str(c.phone, 40),
        email: str(c.email, MAX.short),
        notes: str(c.notes, MAX.body),
      };
    }),
  };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate(); // month is 1-based here
}

// `iso` plus `months`, keeping the day of month where the target month has it and otherwise
// clamping to that month's last day (Jan 31 + 1 month = Feb 28/29, not Mar 3).
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`;
}

const STEP: Record<Exclude<Repeat, "none">, number> = { monthly: 1, quarterly: 3, yearly: 12 };

// The next due date after one is done. The step is always counted from the original schedule
// (so a payment due on the 1st stays on the 1st however late it was ticked), and it keeps
// stepping until the date is after `today`, so a quarter that was skipped doesn't leave a pile
// of overdue copies of itself. Returns "" for a one-off, which is simply finished.
export function nextDue(due: string, repeat: Repeat, today: string): string {
  if (repeat === "none") return "";
  if (!isDate(due)) return "";
  const step = STEP[repeat];
  let k = 1;
  let next = addMonths(due, step * k);
  while (next <= today && k < 600) {
    k += 1;
    next = addMonths(due, step * k);
  }
  return next;
}

// Marks one upkeep item done today. A repeating item jumps to its next date; a one-off is
// removed from the schedule (its due date clears, so it reads as finished and stays on record).
export function completeUpkeep(hub: Hub, id: string, today: string): Hub | null {
  const item = hub.upkeep.find((u) => u.id === id);
  if (!item) return null;
  return {
    ...hub,
    upkeep: hub.upkeep.map((u) =>
      u.id === id ? { ...u, lastDone: today, due: nextDue(u.due, u.repeat, today) } : u,
    ),
  };
}

export function todayIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return parts; // en-CA is YYYY-MM-DD
}
