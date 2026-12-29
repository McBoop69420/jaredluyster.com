// DOM rendering for the shared board, pools and results. Takes resolved card objects,
// so it works the same for a local draft and for a board handed down by the server.

import { COLOR_ORDER, groupKey } from "./draft.js";

const GROUP_ORDER = [...COLOR_ORDER, "M", "C", "L"];
const GROUP_LABELS = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
  M: "Multicolor",
  C: "Colorless",
  L: "Land",
};

export function plural(count, noun) {
  return `${count} ${count === 1 ? noun : `${noun}s`}`;
}

export function costLabel(card) {
  if (card.isLand && card.colors.length === 0) {
    return "Land";
  }
  return `${card.cmc} · ${card.colors.length ? card.colors.join("") : "C"}`;
}

// Takes `{ card, index }` entries. `onPick` receives the index — the card's position on the
// whole board, never its id: an undersized cube can deal the same card twice into the pool,
// so position is the only unambiguous handle. `queue` adds a queue button to each tile:
// `{ has(index), toggle(index) }`.
export function renderCardGrid(container, template, entries, onPick, queue = null) {
  container.textContent = "";

  entries.forEach(({ card, index }) => {
    const tile = template.content.cloneNode(true);
    const button = tile.querySelector(".card-button");
    const image = tile.querySelector("img");

    image.src = card.image;
    image.alt = card.name;
    tile.querySelector(".card-name").textContent = card.name;
    tile.querySelector(".card-cost").textContent = costLabel(card);

    if (onPick) {
      button.title = `Pick ${card.name}`;
      button.addEventListener("click", () => onPick(index));
    } else {
      button.disabled = true;
    }

    if (queue) {
      const queued = queue.has(index);
      const queueButton = tile.querySelector(".queue-button");
      queueButton.hidden = false;
      queueButton.textContent = queued ? "Queued" : "+ Queue";
      queueButton.setAttribute("aria-pressed", String(queued));
      queueButton.setAttribute("aria-label", `${queued ? "Take" : "Put"} ${card.name} ${queued ? "out of" : "in"} your queue`);
      queueButton.addEventListener("click", () => queue.toggle(index));
    }

    container.append(tile);
  });
}

export function renderPool(listElement, countElement, cards) {
  if (countElement) {
    countElement.textContent = plural(cards.length, "card");
  }

  listElement.textContent = "";

  for (const [group, groupCards] of groupPool(cards)) {
    const section = document.createElement("section");
    section.className = "pool-group";

    const heading = document.createElement("h3");
    heading.textContent = `${GROUP_LABELS[group]} (${groupCards.length})`;
    section.append(heading);

    const list = document.createElement("ul");
    for (const card of groupCards) {
      const item = document.createElement("li");
      item.textContent = card.name;
      item.title = `${card.name} — ${costLabel(card)}`;
      list.append(item);
    }

    section.append(list);
    listElement.append(section);
  }
}

function groupPool(cards) {
  const groups = new Map();

  for (const card of cards) {
    const key = groupKey(card);
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(card);
  }

  for (const groupCards of groups.values()) {
    groupCards.sort((a, b) => a.cmc - b.cmc || a.name.localeCompare(b.name));
  }

  return [...groups].sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]));
}

// Everyone's picks so far, a fold-out per seat. `open` is the set of seats left open, kept
// by the caller because the list is rebuilt on every pick.
export function renderTable(container, seats, open) {
  container.textContent = "";

  for (const { seat, name, cards } of seats) {
    const fold = document.createElement("details");
    fold.className = "table-seat";
    fold.open = open.has(seat);
    fold.addEventListener("toggle", () => {
      if (fold.open) open.add(seat);
      else open.delete(seat);
    });

    const summary = document.createElement("summary");
    const title = document.createElement("strong");
    title.textContent = `${name} · ${cards.length}`;
    summary.append(title);

    const last = document.createElement("span");
    last.className = "muted-line";
    last.textContent = cards.length ? `Last: ${cards[cards.length - 1].name}` : "No picks yet";
    summary.append(last);

    const list = document.createElement("div");
    list.className = "pool-list";
    renderPool(list, null, cards);

    fold.append(summary, list);
    container.append(fold);
  }
}

export function renderQueue(container, cards, { onRemove, onUp }) {
  container.textContent = "";

  cards.forEach(({ ref, card }, place) => {
    const item = document.createElement("li");

    const name = document.createElement("span");
    name.className = "queue-name";
    name.textContent = card.name;
    name.title = `${card.name} — ${costLabel(card)}`;
    item.append(name);

    // Floated right, so the first one ends up outermost.
    item.append(queueAction("×", `Take ${card.name} out of your queue`, () => onRemove(ref)));
    if (place > 0) item.append(queueAction("↑", `Move ${card.name} up`, () => onUp(ref)));
    container.append(item);
  });
}

function queueAction(text, label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

export function sortForResults(cards) {
  return cards
    .slice()
    .sort(
      (a, b) =>
        GROUP_ORDER.indexOf(groupKey(a)) - GROUP_ORDER.indexOf(groupKey(b)) ||
        a.cmc - b.cmc ||
        a.name.localeCompare(b.name)
    );
}

export function decklistText(cards) {
  const counts = new Map();

  for (const card of cards) {
    counts.set(card.name, (counts.get(card.name) || 0) + 1);
  }

  return [...counts].map(([name, count]) => `${count} ${name}`).join("\n");
}
