// What the drafter sees of the board, and what they have lined up from it: filtering,
// sorting, the pick queue, and when to call them. No DOM, so it runs under `node --test`.

import { groupKey } from "./draft.js";

const GROUPS = ["W", "U", "B", "R", "G", "M", "C", "L"];

export const NO_FILTER = { text: "", groups: [], type: "", cmc: "", sort: "" };

/* ---------- search and filter ---------- */

export function isFiltered(filter) {
  return Boolean(filter.text.trim() || filter.groups.length || filter.type || filter.cmc);
}

// Cards in, `{ card, index }` out. `index` is the card's place on the whole board: that
// is what a pick names, so it has to survive filtering and sorting.
export function viewBoard(cards, filter) {
  const words = plain(filter.text).split(" ").filter(Boolean);

  const entries = cards
    .map((card, index) => ({ card, index }))
    .filter(({ card }) => {
      if (words.length) {
        const name = plain(card.name);
        if (!words.every((word) => name.includes(word))) return false;
      }
      if (filter.groups.length && !filter.groups.includes(groupKey(card))) return false;
      if (filter.type === "creature" && !card.isCreature) return false;
      if (filter.type === "spell" && (card.isCreature || card.isLand)) return false;
      if (filter.type === "land" && !card.isLand) return false;
      if (filter.cmc === "6+") return card.cmc >= 6 && !card.isLand;
      if (filter.cmc !== "") return Math.floor(card.cmc) === Number(filter.cmc) && !card.isLand;
      return true;
    });

  const byName = (a, b) => a.card.name.localeCompare(b.card.name) || a.index - b.index;
  const byCmc = (a, b) => a.card.cmc - b.card.cmc || byName(a, b);
  const byColor = (a, b) =>
    GROUPS.indexOf(groupKey(a.card)) - GROUPS.indexOf(groupKey(b.card)) || byCmc(a, b);
  const order = { name: byName, cmc: byCmc, color: byColor }[filter.sort];

  return order ? entries.sort(order) : entries;
}

// "Lim-Dûl's Vault" is found by "lim duls".
function plain(text) {
  return String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’,.]/g, "")
    .replace(/[^a-z0-9]+/gi, " ")
    .trim()
    .toLowerCase();
}

/* ---------- pick queue ---------- */

// A queue is a list of refs, next first. An undersized cube can put one card on the board
// twice; it is queued once, and stays while a copy is left.
export function toggleQueued(queue, ref) {
  return queue.includes(ref) ? queue.filter((entry) => entry !== ref) : [...queue, ref];
}

export function moveUp(queue, ref) {
  const at = queue.indexOf(ref);
  if (at < 1) return queue;
  const next = queue.slice();
  [next[at - 1], next[at]] = [next[at], next[at - 1]];
  return next;
}

// Splits a queue into what can still be had and what has gone.
export function pruneQueue(queue, boardRefs) {
  const board = new Set(boardRefs);
  return {
    queue: queue.filter((ref) => board.has(ref)),
    gone: queue.filter((ref) => !board.has(ref)),
  };
}

/* ---------- turn notice ---------- */

// Says when to call the drafter: once as their turn comes round, not again for the second
// card of it, nor for the back-to-back turn at the end of a snake lap, nor on page load.
export class TurnWatch {
  constructor() {
    this.mine = null;
  }

  update(mine) {
    const called = mine && this.mine === false;
    this.mine = mine;
    return called;
  }
}
