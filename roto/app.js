import { cardsOf, createDraft, makeSeed, pickCard, picksRemaining } from "./draft.js";
import { fetchCubeCards, parseCubeId } from "./cube.js";
import {
  clearDraft,
  clearQueue,
  clearSeat,
  loadDraft,
  loadQueue,
  loadSeat,
  saveDraft,
  saveQueue,
  saveSeat,
} from "./storage.js";
import {
  isFiltered,
  moveUp,
  NO_FILTER,
  pruneQueue,
  toggleQueued,
  TurnWatch,
  viewBoard,
} from "./board-view.js";
import { alertsOn, callToTable, markTitle, setAlerts } from "./alerts.js";
import {
  decklistText,
  plural,
  renderCardGrid,
  renderPool,
  renderQueue,
  renderTable,
  sortForResults,
} from "./render.js";

const els = {
  setupView: document.querySelector("#setup-view"),
  lobbyView: document.querySelector("#lobby-view"),
  draftView: document.querySelector("#draft-view"),
  resultsView: document.querySelector("#results-view"),
  setupForm: document.querySelector("#setup-form"),
  joinForm: document.querySelector("#join-form"),
  joinCode: document.querySelector("#join-code"),
  modeSolo: document.querySelector("#mode-solo"),
  modeFriends: document.querySelector("#mode-friends"),
  nameField: document.querySelector("#name-field"),
  playerName: document.querySelector("#player-name"),
  playersHint: document.querySelector("#players-hint"),
  setupLead: document.querySelector("#setup-lead"),
  lobbyCode: document.querySelector("#lobby-code"),
  lobbyStatus: document.querySelector("#lobby-status"),
  seatList: document.querySelector("#seat-list"),
  startRoom: document.querySelector("#start-room"),
  copyRoomLink: document.querySelector("#copy-room-link"),
  tableStatus: document.querySelector("#table-status"),
  tablePools: document.querySelector("#table-pools"),
  connection: document.querySelector("#connection-status"),
  setupStatus: document.querySelector("#setup-status"),
  startButton: document.querySelector("#start-draft"),
  cubeUrl: document.querySelector("#cube-url"),
  players: document.querySelector("#players"),
  cardsPerPlayer: document.querySelector("#cards-per-player"),
  seedInput: document.querySelector("#seed"),
  doublePicks: document.querySelector("#double-picks"),
  doublePicksConfig: document.querySelector("#double-picks-config"),
  doublePickAfter: document.querySelector("#double-pick-after"),
  boardHeading: document.querySelector("#board-heading"),
  pickInstruction: document.querySelector("#pick-instruction"),
  boardGrid: document.querySelector("#board-grid"),
  poolList: document.querySelector("#pool-list"),
  poolCount: document.querySelector("#pool-count"),
  progress: document.querySelector("#draft-progress"),
  restart: document.querySelector("#restart"),
  resultsGrid: document.querySelector("#results-grid"),
  resultsSummary: document.querySelector("#results-summary"),
  copyDecklist: document.querySelector("#copy-decklist"),
  copySeedLink: document.querySelector("#copy-seed-link"),
  cardTemplate: document.querySelector("#card-template"),
  turnBanner: document.querySelector("#turn-banner"),
  turnAlerts: document.querySelector("#turn-alerts"),
  filterText: document.querySelector("#filter-text"),
  filterGroups: document.querySelector("#filter-groups"),
  filterType: document.querySelector("#filter-type"),
  filterCmc: document.querySelector("#filter-cmc"),
  filterSort: document.querySelector("#filter-sort"),
  filterClear: document.querySelector("#filter-clear"),
  filterCount: document.querySelector("#filter-count"),
  tabs: [...document.querySelectorAll(".side-tabs [role=tab]")],
  tabQueue: document.querySelector("#tab-queue"),
  tabTable: document.querySelector("#tab-table"),
  tabPool: document.querySelector("#tab-pool"),
  queueHint: document.querySelector("#queue-hint"),
  queuePick: document.querySelector("#queue-pick"),
  queueAuto: document.querySelector("#queue-auto"),
  queueAutoField: document.querySelector("#queue-auto-field"),
  queueList: document.querySelector("#queue-list"),
  queueGone: document.querySelector("#queue-gone"),
  tableList: document.querySelector("#table-list"),
};

let draft = null;
let mode = "solo";
let room = null;

// The board on screen, solo or live: what the filters, queue and grid all work from.
let table = null;
let filter = { ...NO_FILTER };
let queue = { refs: [], auto: false };
let goneFromQueue = [];
let gridKey = "";
let autoTried = null;
let turnWatch = new TurnWatch();
const openSeats = new Set();

init();

function init() {
  els.doublePicks.addEventListener("change", syncDoublePicksVisibility);
  els.cardsPerPlayer.addEventListener("input", clampDoublePickAfter);
  els.setupForm.addEventListener("submit", onSetupSubmit);
  els.joinForm.addEventListener("submit", onJoinSubmit);
  els.restart.addEventListener("click", onRestart);
  els.copyDecklist.addEventListener("click", onCopyDecklist);
  els.copySeedLink.addEventListener("click", onCopySeedLink);
  els.copyRoomLink.addEventListener("click", onCopyRoomLink);
  els.startRoom.addEventListener("click", () => room?.start());
  els.modeSolo.addEventListener("click", () => setMode("solo"));
  els.modeFriends.addEventListener("click", () => setMode("friends"));

  bindDraftTools();
  applyUrlParams();
  syncDoublePicksVisibility();

  const invited = new URLSearchParams(window.location.search).get("room");
  if (invited) {
    setMode("friends");
    joinRoom(normalizeCode(invited));
    return;
  }

  const saved = loadDraft();
  if (saved) {
    draft = saved;
    openTable("solo");
    resumeDraft();
  }
}

function setMode(next) {
  mode = next;
  const friends = next === "friends";

  els.modeSolo.classList.toggle("is-active", !friends);
  els.modeFriends.classList.toggle("is-active", friends);
  els.modeSolo.setAttribute("aria-selected", String(!friends));
  els.modeFriends.setAttribute("aria-selected", String(friends));

  els.joinForm.hidden = !friends;
  els.nameField.hidden = !friends;
  els.startButton.textContent = friends ? "Create Room" : "Start Draft";
  els.playersHint.textContent = friends
    ? "Seats nobody claims are drafted by bots."
    : "You are seat 1. The rest are bots.";
  els.setupLead.textContent = friends
    ? "Create a table, share the code, and draft together. Any seat still empty when you start is filled by a bot."
    : "Paste a CubeCobra cube link, pick your table size, and draft against bots. Everything runs in your browser — share the seed to replay the exact same draft.";

  // The seed only reproduces a solo draft; multiplayer pools are dealt by the server.
  els.seedInput.closest(".field").hidden = friends;
}

/* ---------- setup ---------- */

function applyUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const fields = {
    cube: els.cubeUrl,
    seed: els.seedInput,
    players: els.players,
    cardsPerPlayer: els.cardsPerPlayer,
  };

  for (const [param, element] of Object.entries(fields)) {
    const value = params.get(param);
    if (value) {
      element.value = value;
    }
  }

  const doubleAfter = params.get("doublePickAfter");
  if (doubleAfter) {
    els.doublePicks.checked = true;
    els.doublePickAfter.value = doubleAfter;
  }
}

function syncDoublePicksVisibility() {
  els.doublePicksConfig.hidden = !els.doublePicks.checked;
  clampDoublePickAfter();
}

function clampDoublePickAfter() {
  const max = Math.max(1, Number(els.cardsPerPlayer.value) - 1);
  els.doublePickAfter.max = String(max);
  if (Number(els.doublePickAfter.value) > max) {
    els.doublePickAfter.value = String(max);
  }
}

async function onSetupSubmit(event) {
  event.preventDefault();

  const config = readConfig();
  if (!config.cubeId) {
    setSetupStatus("That doesn't look like a CubeCobra cube link or ID.", true);
    return;
  }

  if (mode === "friends") {
    await createRoomFlow(config);
    return;
  }

  els.startButton.disabled = true;
  setSetupStatus("Loading cube from CubeCobra…");

  try {
    const cards = await fetchCubeCards(config.cubeId);

    if (cards.length < config.players) {
      throw new Error(
        `This cube has ${cards.length} usable cards — not enough for a ${config.players}-player table.`
      );
    }

    draft = createDraft(config, cards);
    saveDraft(draft);
    clearQueue("solo");
    openTable("solo");
    resumeDraft();
    setSetupStatus("");
  } catch (error) {
    console.error(error);
    setSetupStatus(
      error.message || "Could not load that cube. Check the link and try again.",
      true
    );
  } finally {
    els.startButton.disabled = false;
  }
}

function readConfig() {
  return {
    cubeId: parseCubeId(els.cubeUrl.value),
    players: clamp(els.players.value, 2, 8),
    cardsPerPlayer: clamp(els.cardsPerPlayer.value, 4, 120),
    doublePickAfter: els.doublePicks.checked ? Number(els.doublePickAfter.value) : 0,
    seed: els.seedInput.value.trim() || makeSeed(),
  };
}

/* ---------- multiplayer ---------- */

// Loaded on demand so a solo draft never fetches the networking code.
async function roomModule() {
  return import("./room-client.js");
}

async function createRoomFlow(config) {
  els.startButton.disabled = true;
  setSetupStatus("Creating the room…");

  try {
    const { createRoom } = await roomModule();
    const created = await createRoom({
      cubeId: config.cubeId,
      players: config.players,
      cardsPerPlayer: config.cardsPerPlayer,
      doublePickAfter: config.doublePickAfter,
      hostName: playerName(),
    });

    setSetupStatus("");
    await joinRoom(created.code, created.undersized);
  } catch (error) {
    console.error(error);
    setSetupStatus(error.message || "Could not create the room.", true);
  } finally {
    els.startButton.disabled = false;
  }
}

async function onJoinSubmit(event) {
  event.preventDefault();

  const code = normalizeCode(els.joinCode.value);
  if (code.length !== 8) {
    setSetupStatus("A room code is eight characters, like XXXX-XXXX.", true);
    return;
  }

  await joinRoom(code);
}

async function joinRoom(code, undersized = false) {
  const { RoomClient, roomInfo } = await roomModule();
  const saved = loadSeat(code);

  if (!saved) {
    const info = await roomInfo(code);
    if (!info.exists) {
      setMode("friends");
      showView("setup");
      setSetupStatus("No room with that code — check it and try again.", true);
      return;
    }
  }

  room?.close();
  openTable(code);
  room = new RoomClient({
    code,
    token: saved?.token,
    name: playerName(),
    onChange: renderRoom,
    onEvent: onRoomEvent,
  });

  if (undersized) {
    setLobbyStatus("Heads up: this cube is smaller than the draft, so cards will repeat.");
  }

  showView("lobby");
  els.lobbyCode.textContent = prettyCode(code);
}

function onRoomEvent(event) {
  if (event.type === "seat") {
    saveSeat(event.code, { seat: event.seat, token: event.token, name: playerName() });
    return;
  }

  if (event.type === "error") {
    if (event.fatal) {
      clearSeat(room?.code);
      showView("setup");
      setMode("friends");
      setSetupStatus(event.message, true);
      return;
    }
    // Whatever the automatic pick tried did not happen, so it may try again.
    autoTried = null;
    setLobbyStatus(event.message, true);
  }
}

function renderRoom(client) {
  renderConnection(client.status);

  if (client.done) {
    clearQueue(client.code);
    markTitle(false);
    showView("results");
    renderRoomResults(client);
    return;
  }

  if (client.phase === "lobby") {
    // Counts as not being up, so the first drafter is called when the host starts.
    if (client.room) turnWatch.update(false);
    showView("lobby");
    renderSeatList(client);
    return;
  }

  showView("draft");
  renderRoomDraft(client);
}

function renderSeatList(client) {
  els.startRoom.hidden = !client.isHost;
  els.seatList.textContent = "";

  const seats = client.room?.seats || [];
  for (const seat of seats) {
    const row = document.createElement("div");
    row.className = "seat-row";
    if (seat.seat === client.seat) {
      row.classList.add("is-you");
    }

    const label = document.createElement("span");
    label.className = "seat-name";
    label.textContent = seat.claimed || seat.kind === "bot" ? seat.name : "Open seat";
    row.append(label);

    const tag = document.createElement("span");
    tag.className = "seat-tag";
    tag.textContent = seatTagText(seat, client);
    row.append(tag);

    els.seatList.append(row);
  }
}

function seatTagText(seat, client) {
  if (seat.seat === client.seat) return "You";
  if (seat.kind === "bot") return "Bot";
  if (!seat.claimed) return "Waiting";
  if (seat.seat === client.room?.hostSeat) return seat.connected ? "Host" : "Host · away";
  return seat.connected ? "Ready" : "Away";
}

function renderRoomDraft(client) {
  const turn = client.turn;
  const board = client.cards(client.board);
  const turnSeat = turn ? client.room?.seats?.[turn.currentSeat] : null;
  const myTurn = Boolean(turn) && turn.currentSeat === client.seat;

  els.boardHeading.textContent = myTurn
    ? "Your turn"
    : turn
    ? `${turnSeat ? turnSeat.name : `Seat ${turn.currentSeat + 1}`}'s pick`
    : "Waiting for the table";

  if (!turn) {
    els.pickInstruction.textContent = "";
  } else if (myTurn && client.remaining > 1) {
    els.pickInstruction.textContent = `Choose ${client.remaining} cards — click them one at a time.`;
  } else if (myTurn && client.remaining === 1) {
    els.pickInstruction.textContent = "Choose a card.";
  } else {
    els.pickInstruction.textContent = `Waiting for ${turnSeat ? turnSeat.name : "them"}…`;
  }

  els.progress.textContent = turn ? `${board.length} cards left in the pool` : "";

  const seats = client.room?.seats || [];
  renderPool(els.poolList, els.poolCount, client.cards(client.pool));
  els.tabPool.textContent = `Yours ${client.pool.length}`;
  renderTableStatus(client);

  table = {
    id: client.code,
    catalog: client.catalog,
    refs: client.board,
    // A turn frame only arrives with a board, so before one the board is not empty, just unknown.
    known: Boolean(turn) && client.catalogComplete,
    myTurn,
    canPick: myTurn && client.remaining > 0 && client.pendingPick === null,
    pick: (index) => client.pick(index),
    // A room server from before this was added sends no picks; the tab then stays away.
    seats: turn?.pools?.map((refs, seat) => ({
      seat,
      name: seat === client.seat ? "You" : seats[seat]?.name || `Seat ${seat + 1}`,
      cards: client.cards(refs),
    })),
  };
  renderBoardTools();

  const auto = queue.auto && queue.refs.length > 0;
  if (turnWatch.update(myTurn) && !auto) {
    callToTable(client.remaining > 1 ? `You have ${client.remaining} picks.` : "The table is waiting on you.");
  }

  // One try per owed card: a stray frame while a pick is in flight must not send another.
  if (client.status !== "connected") {
    autoTried = null;
  } else if (auto && table.canPick && autoTried !== client.seq) {
    autoTried = client.seq;
    pickFromQueue();
  }
}

function renderTableStatus(client) {
  const seats = client.room?.seats || [];
  const turn = client.turn;
  const sizes = turn?.poolSizes || [];

  els.tableStatus.hidden = false;
  els.tableStatus.textContent = "";

  for (const seat of seats) {
    const chip = document.createElement("span");
    chip.className = "seat-chip";

    const isTurn = Boolean(turn) && turn.currentSeat === seat.seat;
    if (isTurn) chip.classList.add("is-turn");
    if (seat.seat === client.seat) chip.classList.add("is-you");
    if (!seat.connected && seat.kind === "human") chip.classList.add("is-away");

    chip.textContent = `${seat.name} · ${sizes[seat.seat] ?? 0}`;
    if (isTurn) chip.title = `${seat.name} is picking`;

    // The host can hand an abandoned seat to a bot rather than let it stall the table.
    if (client.isHost && seat.kind === "human" && !seat.connected) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "seat-botify";
      button.textContent = "Make bot";
      button.addEventListener("click", () => client.botify(seat.seat));
      chip.append(button);
    }

    els.tableStatus.append(chip);
  }
}

function renderRoomResults(client) {
  els.boardGrid.textContent = "";
  els.tableStatus.hidden = true;

  const mine = client.cards(client.done.pools[client.seat] || []);
  const creatures = mine.filter((card) => card.isCreature).length;
  const seats = client.done.seats;

  els.resultsSummary.textContent =
    `${plural(mine.length, "card")} drafted with ` +
    `${plural(seats.filter((seat) => seat.kind === "human").length, "drafter")} — ` +
    `${plural(creatures, "creature")}.`;

  renderCardGrid(els.resultsGrid, els.cardTemplate, viewBoard(sortForResults(mine), NO_FILTER), null);
  els.copySeedLink.hidden = true;

  // Everyone's pool is public once the draft is over — that is the payoff.
  els.tablePools.hidden = false;
  els.tablePools.textContent = "";

  client.done.pools.forEach((refs, seat) => {
    if (seat === client.seat) return;

    const section = document.createElement("section");
    section.className = "table-pool";

    const heading = document.createElement("h3");
    heading.textContent = `${seats[seat].name} — ${plural(refs.length, "card")}`;
    section.append(heading);

    const list = document.createElement("div");
    list.className = "pool-list";
    renderPool(list, null, client.cards(refs));
    section.append(list);

    els.tablePools.append(section);
  });
}

function renderConnection(status) {
  const labels = {
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    connected: "",
  };

  const text = labels[status] ?? "";
  els.connection.textContent = text;
  els.connection.hidden = !text;
}

function playerName() {
  return els.playerName.value.trim() || "";
}

function normalizeCode(value) {
  return String(value || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
}

function prettyCode(code) {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

function setLobbyStatus(message, isError = false) {
  els.lobbyStatus.textContent = message;
  els.lobbyStatus.classList.toggle("error", isError);
}

async function onCopyRoomLink() {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("room", room.code);
  await copyWithFeedback(els.copyRoomLink, url.toString());
}

/* ---------- draft loop ---------- */

function resumeDraft() {
  showView(draft.finished ? "results" : "draft");

  if (draft.finished) {
    renderResults();
  } else {
    renderDraft();
  }
}

function onCardPicked(index) {
  const outcome = pickCard(draft, index);
  saveDraft(draft);

  if (outcome === "finished") {
    showView("results");
    renderResults();
    return;
  }

  renderDraft();
}

/* ---------- rendering ---------- */

function showView(name) {
  els.setupView.hidden = name !== "setup";
  els.lobbyView.hidden = name !== "lobby";
  els.draftView.hidden = name !== "draft";
  els.resultsView.hidden = name !== "results";
  els.restart.hidden = name === "setup";
  els.progress.hidden = name !== "draft";
  if (name !== "draft") els.turnAlerts.hidden = name !== "lobby";
}

function renderDraft() {
  const board = draft.pool;
  const remaining = picksRemaining(draft);

  els.boardHeading.textContent = `Pick ${draft.pools[0].length + 1} of ${draft.config.cardsPerPlayer}`;
  els.pickInstruction.textContent =
    remaining > 1 ? `Choose ${remaining} cards — click them one at a time.` : "Choose a card.";
  els.progress.textContent = `${board.length} cards left in the pool`;

  renderPool(els.poolList, els.poolCount, cardsOf(draft.catalog, draft.pools[0]));
  els.tabPool.textContent = `Yours ${draft.pools[0].length}`;

  table = {
    id: "solo",
    catalog: draft.catalog,
    refs: board,
    known: true,
    myTurn: true,
    canPick: true,
    pick: onCardPicked,
    seats: draft.pools.map((refs, seat) => ({
      seat,
      name: seat === 0 ? "You" : `Bot ${seat + 1}`,
      cards: cardsOf(draft.catalog, refs),
    })),
  };
  renderBoardTools();
}

/* ---------- board tools: filters, queue, everyone's picks ---------- */

function bindDraftTools() {
  els.filterText.addEventListener("input", readFilter);
  for (const select of [els.filterType, els.filterCmc, els.filterSort]) {
    select.addEventListener("change", readFilter);
  }
  els.filterGroups.addEventListener("click", (event) => {
    const button = event.target.closest("[data-group]");
    if (!button) return;
    button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
    readFilter();
  });
  els.filterClear.addEventListener("click", () => {
    clearFilter();
    renderBoardTools();
    els.filterText.focus();
  });

  for (const tab of els.tabs) {
    tab.addEventListener("click", () => showTab(tab));
  }

  els.queuePick.addEventListener("click", pickFromQueue);
  els.queueAuto.addEventListener("change", () => {
    setQueue({ ...queue, auto: els.queueAuto.checked });
    // Switched on during my turn, it should act on this turn.
    if (room) renderRoom(room);
  });

  els.turnAlerts.addEventListener("click", async () => {
    const asked = setAlerts(!alertsOn());
    renderAlertsButton();
    await asked;
  });
  renderAlertsButton();
}

// Starts the tools afresh for a table, with whatever queue was saved for it.
function openTable(id) {
  table = null;
  queue = loadQueue(id);
  goneFromQueue = [];
  gridKey = "";
  autoTried = null;
  turnWatch = new TurnWatch();
  openSeats.clear();
  clearFilter();
  showTab(els.tabPool);
}

function readFilter() {
  filter = {
    text: els.filterText.value,
    groups: [...els.filterGroups.querySelectorAll("[aria-pressed=true]")].map((b) => b.dataset.group),
    type: els.filterType.value,
    cmc: els.filterCmc.value,
    sort: els.filterSort.value,
  };
  renderBoardTools();
}

// The order is a preference rather than a filter, so clearing leaves it.
function clearFilter() {
  els.filterText.value = "";
  els.filterType.value = "";
  els.filterCmc.value = "";
  for (const button of els.filterGroups.children) button.setAttribute("aria-pressed", "false");
  filter = { ...NO_FILTER, sort: els.filterSort.value };
}

function showTab(chosen) {
  for (const tab of els.tabs) {
    const selected = tab === chosen;
    tab.setAttribute("aria-selected", String(selected));
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
  }
}

function renderAlertsButton() {
  els.turnAlerts.textContent = `Turn alerts: ${alertsOn() ? "on" : "off"}`;
  els.turnAlerts.setAttribute("aria-pressed", String(alertsOn()));
}

function setQueue(next) {
  queue = next;
  if (table) saveQueue(table.id, queue);
}

function pickFromQueue() {
  const index = table && table.canPick ? table.refs.indexOf(queue.refs[0]) : -1;
  if (index !== -1) table.pick(index);
}

function renderBoardTools() {
  if (!table) return;

  if (table.known) {
    const { queue: refs, gone } = pruneQueue(queue.refs, table.refs);
    if (gone.length) {
      // My own picks leave the queue too, but those are no surprise.
      const mine = new Set(room ? room.pool : draft.pools[0]);
      goneFromQueue = gone.filter((ref) => !mine.has(ref));
      setQueue({ ...queue, refs });
    }
  }

  renderGrid();
  renderQueuePanel();

  els.turnBanner.classList.toggle("is-mine", Boolean(room) && table.myTurn);
  // Solo, it is always your turn.
  markTitle(Boolean(room) && table.myTurn);
  els.turnAlerts.hidden = !room;

  els.tabTable.hidden = !table.seats;
  if (table.seats) renderTable(els.tableList, table.seats, openSeats);
}

function renderGrid() {
  const { refs, catalog, canPick } = table;
  const entries = table.known ? viewBoard(cardsOf(catalog, refs), filter) : [];

  els.filterClear.hidden = !isFiltered(filter);
  els.filterCount.textContent = !isFiltered(filter)
    ? ""
    : entries.length
    ? `${entries.length} of ${refs.length}`
    : "No cards match";

  // A live table sends several frames a pick. Rebuilding hundreds of images for each
  // would flicker and lose the scroll, so only do it when the grid would differ.
  const key = JSON.stringify([
    table.id,
    canPick,
    entries.map(({ index }) => [index, refs[index], queue.refs.includes(refs[index])]),
  ]);
  if (key === gridKey) return;
  gridKey = key;

  renderCardGrid(els.boardGrid, els.cardTemplate, entries, canPick ? (index) => table.pick(index) : null, {
    has: (index) => queue.refs.includes(refs[index]),
    toggle: (index) => {
      goneFromQueue = [];
      setQueue({ ...queue, refs: toggleQueued(queue.refs, refs[index]) });
      renderBoardTools();
    },
  });
}

function renderQueuePanel() {
  const cards = table.known ? queue.refs.map((ref) => ({ ref, card: table.catalog[ref] })) : [];

  els.tabQueue.textContent = `Queue ${cards.length}`;
  els.queueHint.hidden = cards.length > 0;
  els.queuePick.hidden = cards.length === 0;
  els.queuePick.disabled = !table.canPick;
  els.queueAutoField.hidden = !room;
  els.queueAuto.checked = queue.auto;
  els.queueGone.textContent = goneFromQueue.length
    ? `Taken from your queue: ${goneFromQueue.map((ref) => table.catalog[ref].name).join(", ")}.`
    : "";

  renderQueue(els.queueList, cards, {
    onRemove: (ref) => {
      setQueue({ ...queue, refs: toggleQueued(queue.refs, ref) });
      renderBoardTools();
    },
    onUp: (ref) => {
      setQueue({ ...queue, refs: moveUp(queue.refs, ref) });
      renderBoardTools();
    },
  });
}

function renderResults() {
  // Drop the spent board so its tiles stop carrying live pick handlers.
  els.boardGrid.textContent = "";
  gridKey = "";
  clearQueue("solo");

  const pool = cardsOf(draft.catalog, draft.pools[0]);
  const creatures = pool.filter((card) => card.isCreature).length;
  const article = draft.config.players === 8 ? "an" : "a";

  els.resultsSummary.textContent =
    `${plural(pool.length, "card")} at ${article} ${draft.config.players}-player table — ` +
    `${plural(creatures, "creature")}. Seed: ${draft.config.seed}`;

  renderCardGrid(els.resultsGrid, els.cardTemplate, viewBoard(sortForResults(pool), NO_FILTER), null);
}

/* ---------- actions ---------- */

function onRestart() {
  clearDraft();
  clearQueue("solo");
  draft = null;
  table = null;
  markTitle(false);

  room?.close();
  room = null;

  // Drop ?room= so a reload does not rejoin the table we just left.
  if (new URLSearchParams(window.location.search).has("room")) {
    window.history.replaceState(null, "", window.location.pathname);
  }

  els.tableStatus.hidden = true;
  els.tablePools.hidden = true;
  els.copySeedLink.hidden = false;
  renderConnection("connected");
  setLobbyStatus("");
  showView("setup");
  setSetupStatus("");
}

async function onCopyDecklist() {
  const pool = room?.done
    ? room.cards(room.done.pools[room.seat] || [])
    : cardsOf(draft.catalog, draft.pools[0]);

  await copyWithFeedback(els.copyDecklist, decklistText(pool));
}

async function onCopySeedLink() {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("cube", draft.config.cubeId);
  url.searchParams.set("seed", draft.config.seed);
  url.searchParams.set("players", String(draft.config.players));
  url.searchParams.set("cardsPerPlayer", String(draft.config.cardsPerPlayer));

  if (draft.config.doublePickAfter > 0) {
    url.searchParams.set("doublePickAfter", String(draft.config.doublePickAfter));
  }

  await copyWithFeedback(els.copySeedLink, url.toString());
}

async function copyWithFeedback(button, text) {
  await navigator.clipboard.writeText(text);
  const original = button.textContent;
  button.textContent = "Copied";
  window.setTimeout(() => {
    button.textContent = original;
  }, 1200);
}

function setSetupStatus(message, isError = false) {
  els.setupStatus.textContent = message;
  els.setupStatus.classList.toggle("error", isError);
}

/* ---------- utilities ---------- */

function clamp(value, min, max) {
  return Math.min(Math.max(Number(value) || min, min), max);
}
