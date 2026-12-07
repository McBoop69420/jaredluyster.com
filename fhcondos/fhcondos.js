// Condo Owners Hub. Reads /fhcondos/api/hub (private, behind Cloudflare Access). Editors
// (canEdit from the server) also get add / edit / delete / mark-done controls; everyone else
// gets a read-only page. All text goes in with textContent, never innerHTML.
(function () {
  "use strict";

  var API = "/fhcondos/api/";
  var SOON_DAYS = 30;

  var KIND_LABEL = { meeting: "Meeting", payment: "Payment", inspection: "Inspection", maintenance: "Maintenance", filing: "Filing", other: "Other" };
  var REPEAT_LABEL = { none: "Does not repeat", monthly: "Every month", quarterly: "Every 3 months", yearly: "Every year" };
  var STATUS_LABEL = { planned: "Planned", underway: "Underway", onhold: "On hold", done: "Done" };

  function opts(map) {
    return Object.keys(map).map(function (k) { return [k, map[k]]; });
  }

  // Field types: text, date, area, check, select (with options), url.
  var SECTIONS = {
    notices: {
      title: "Notices",
      single: "notice",
      empty: "No notices right now.",
      fields: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "date", label: "Date posted", type: "date" },
        { key: "pinned", label: "Pin to the top", type: "check" },
        { key: "body", label: "Details", type: "area" }
      ]
    },
    upkeep: {
      title: "Upkeep",
      single: "upkeep item",
      empty: "Nothing scheduled yet. Add dues dates, inspections, insurance renewals and meetings here.",
      fields: [
        { key: "title", label: "What needs to be done", type: "text", required: true },
        { key: "kind", label: "Type", type: "select", options: opts(KIND_LABEL) },
        { key: "due", label: "Next due date", type: "date" },
        { key: "repeat", label: "Repeats", type: "select", options: opts(REPEAT_LABEL) },
        { key: "owner", label: "Who is responsible", type: "text" },
        { key: "notes", label: "Notes", type: "area" }
      ]
    },
    projects: {
      title: "Projects",
      single: "project",
      empty: "No open projects.",
      fields: [
        { key: "title", label: "Project", type: "text", required: true },
        { key: "status", label: "Status", type: "select", options: opts(STATUS_LABEL) },
        { key: "owner", label: "Who is handling it", type: "text" },
        { key: "next", label: "Next step", type: "text" },
        { key: "due", label: "Target date", type: "date" },
        { key: "notes", label: "Notes", type: "area" }
      ]
    },
    docs: {
      title: "Documents",
      single: "document",
      empty: "No documents yet. Upload bylaws, rules, minutes, the budget and the insurance certificate.",
      fields: [
        { key: "title", label: "Title", type: "text", required: true },
        { key: "category", label: "Category (Rules, Minutes, Financial...)", type: "text" },
        { key: "file", label: "File (PDF, Word, Excel, images; up to 50 MB)", type: "file" },
        { key: "url", label: "Or a link to the document instead (https://...)", type: "url" }
      ]
    },
    contacts: {
      title: "Contacts",
      single: "contact",
      empty: "No contacts yet.",
      fields: [
        { key: "name", label: "Name", type: "text", required: true },
        { key: "role", label: "Role", type: "text" },
        { key: "phone", label: "Phone", type: "text" },
        { key: "email", label: "Email", type: "text" },
        { key: "notes", label: "Notes", type: "area" }
      ]
    }
  };

  var state = { hub: null, etag: null, canEdit: false, today: "" };
  var main = document.getElementById("main");
  var dialog = document.getElementById("editor");
  var form = document.getElementById("editForm");

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === "class") n.className = attrs[k];
        else if (k === "text") n.textContent = attrs[k];
        else n.setAttribute(k, attrs[k]);
      });
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }

  // ---- dates (YYYY-MM-DD strings, compared as strings, never through the timezone) ----
  function dayNumber(iso) {
    var p = iso.split("-").map(Number);
    return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 864e5);
  }
  function daysUntil(iso) { return dayNumber(iso) - dayNumber(state.today); }
  function fmtDate(iso) {
    if (!iso) return "";
    var p = iso.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }
  function relative(iso) {
    var d = daysUntil(iso);
    if (d === 0) return "today";
    if (d === 1) return "tomorrow";
    if (d === -1) return "1 day overdue";
    if (d < 0) return -d + " days overdue";
    return "in " + d + " days";
  }

  // ---- network ----
  function api(path, init) {
    return fetch(API + path, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) { var e = new Error(data.error || "http-" + res.status); e.status = res.status; throw e; }
        return { data: data, etag: res.headers.get("ETag") };
      });
    });
  }

  function load() {
    return api("hub").then(function (r) {
      state.hub = r.data.hub;
      state.canEdit = r.data.canEdit === true;
      state.today = r.data.today;
      state.etag = r.etag;
      render();
    });
  }

  function save(hub) {
    return api("hub", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "If-Match": state.etag || '"new"' },
      body: JSON.stringify(hub)
    }).then(function (r) {
      state.hub = r.data.hub;
      state.etag = r.etag;
      render();
    });
  }

  var MAX_FILE = 50 * 1024 * 1024;

  function fmtSize(n) {
    if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
    if (n >= 1024) return Math.round(n / 1024) + " KB";
    return n + " bytes";
  }

  function uploadFile(id, file) {
    return fetch(API + "file/" + encodeURIComponent(id), {
      method: "PUT",
      headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
      body: file
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) { var e = new Error(data.error || "http-" + res.status); e.status = res.status; throw e; }
        return data.file;
      });
    });
  }

  function newId() {
    return "x" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function failMessage(e) {
    if (e.status === 412) return "Someone else changed this while you were editing. The page was reloaded: please make your change again.";
    if (e.status === 401 || e.status === 403) return "You don't have permission to change this.";
    return "That didn't save. Try again.";
  }

  // ---- editing ----
  var editing = null; // { section, item|null }

  function openEditor(section, item) {
    var cfg = SECTIONS[section];
    editing = { section: section, item: item };
    document.getElementById("editTitle").textContent = (item ? "Edit " : "Add ") + cfg.single;
    document.getElementById("editErr").textContent = "";
    var box = document.getElementById("editFields");
    box.textContent = "";
    cfg.fields.forEach(function (f) {
      var id = "f-" + f.key;
      var value = item ? item[f.key] : (f.type === "select" ? f.options[0][0] : f.type === "check" ? false : "");
      var input;
      if (f.type === "area") input = el("textarea", { id: id, name: f.key });
      else if (f.type === "select") {
        input = el("select", { id: id, name: f.key }, f.options.map(function (o) { return el("option", { value: o[0], text: o[1] }); }));
      } else if (f.type === "check") input = el("input", { id: id, name: f.key, type: "checkbox" });
      else if (f.type === "file") input = el("input", { id: id, name: f.key, type: "file" });
      else input = el("input", { id: id, name: f.key, type: f.type === "date" ? "date" : f.type === "url" ? "url" : "text" });
      if (f.required) input.required = true;
      if (f.type === "check") input.checked = value === true;
      else if (f.type !== "file") input.value = value || "";
      if (f.type === "check") box.appendChild(el("label", null, [input, f.label]));
      else {
        box.appendChild(el("label", { for: id, text: f.label }));
        box.appendChild(input);
        if (f.type === "file" && item && item.file) {
          box.appendChild(el("p", { class: "meta", text: "Current file: " + item.file.name + " (" + fmtSize(item.file.size) + "). Choose another to replace it." }));
        }
      }
    });
    dialog.showModal();
  }

  function collect(cfg, base) {
    var out = Object.assign({}, base);
    cfg.fields.forEach(function (f) {
      if (f.type === "file") return; // handled by the submit step: the bytes go up before the record is saved
      var input = document.getElementById("f-" + f.key);
      out[f.key] = f.type === "check" ? input.checked : input.value.trim();
    });
    return out;
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (!editing) return;
    var section = editing.section;
    var cfg = SECTIONS[section];
    var item = collect(cfg, editing.item || { id: newId() });
    var picker = document.getElementById("f-file");
    var chosen = picker && picker.files && picker.files[0] ? picker.files[0] : null;
    var err = document.getElementById("editErr");
    if (section === "docs") {
      if (!chosen && !item.file && !item.url) { err.textContent = "Choose a file or paste a link."; return; }
      if (chosen && chosen.size > MAX_FILE) { err.textContent = "That file is " + fmtSize(chosen.size) + ". The limit is 50 MB."; return; }
      if (chosen) { item.url = ""; }
    }
    var submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    err.textContent = chosen ? "Uploading..." : "";

    var upload = chosen ? uploadFile(item.id, chosen).then(function (file) { item.file = file; }) : Promise.resolve();
    upload.then(function () {
      var hub = JSON.parse(JSON.stringify(state.hub));
      var arr = hub[section];
      var at = arr.findIndex(function (x) { return x.id === item.id; });
      if (at >= 0) arr[at] = item; else arr.push(item);
      return save(hub);
    }).then(function () { dialog.close(); }).catch(function (e) {
      // The record didn't save, so a file we just uploaded for it would be left with no owner.
      if (chosen && !(editing.item && editing.item.file)) {
        api("file/" + encodeURIComponent(item.id), { method: "DELETE" }).catch(function () {});
      }
      err.textContent = e.status === 413 ? "That file is too big (50 MB limit)." : failMessage(e);
      if (e.status === 412) load().then(function () { dialog.close(); });
    }).then(function () { submit.disabled = false; });
  });
  document.getElementById("editCancel").addEventListener("click", function () { dialog.close(); });

  function remove(section, item) {
    var label = item.title || item.name;
    if (!window.confirm('Delete "' + label + '"? This can\'t be undone.')) return;
    var hub = JSON.parse(JSON.stringify(state.hub));
    hub[section] = hub[section].filter(function (x) { return x.id !== item.id; });
    save(hub).then(function () {
      if (section === "docs" && item.file) {
        return api("file/" + encodeURIComponent(item.id), { method: "DELETE" }).catch(function () { /* the record is gone; a stray file is harmless */ });
      }
    }).catch(function (e) { window.alert(failMessage(e)); if (e.status === 412) load(); });
  }

  function markDone(item) {
    api("complete/" + encodeURIComponent(item.id), { method: "POST" }).then(function (r) {
      state.hub = r.data.hub;
      state.etag = r.etag;
      render();
    }).catch(function (e) { window.alert(failMessage(e)); if (e.status === 412) load(); });
  }

  function btn(label, cls, fn) {
    var b = el("button", { type: "button", class: "btn " + (cls || ""), text: label });
    b.addEventListener("click", fn);
    return b;
  }

  function editActions(section, item, extra) {
    if (!state.canEdit) return null;
    var kids = (extra || []).concat([
      btn("Edit", "", function () { openEditor(section, item); }),
      btn("Delete", "danger", function () { remove(section, item); })
    ]);
    return el("div", { class: "actions" }, kids);
  }

  // ---- rendering ----
  function upkeepState(u) {
    if (!u.due) return "";
    var d = daysUntil(u.due);
    if (d < 0) return "late";
    if (d <= SOON_DAYS) return "soon";
    return "";
  }

  function upkeepCard(u) {
    var st = upkeepState(u);
    var head = el("h3", null, [
      st === "late" ? el("span", { class: "badge late", text: "Overdue" }) : st === "soon" ? el("span", { class: "badge soon", text: "Coming up" }) : null,
      u.title
    ]);
    var meta = [KIND_LABEL[u.kind] || "Other"];
    if (u.repeat !== "none") meta.push(REPEAT_LABEL[u.repeat]);
    if (u.owner) meta.push("Owner: " + u.owner);
    var when = u.due ? fmtDate(u.due) + " (" + relative(u.due) + ")" : "No date set" + (u.lastDone ? ", last done " + fmtDate(u.lastDone) : "");
    var extra = state.canEdit && u.due ? [btn("Mark done", "primary", function () { markDone(u); })] : [];
    return el("div", { class: "card " + st }, [
      head,
      el("p", { class: "meta", text: when }),
      el("p", { class: "meta", text: meta.join(" · ") }),
      u.notes ? el("p", { text: u.notes }) : null,
      u.due && u.lastDone ? el("p", { class: "meta", text: "Last done " + fmtDate(u.lastDone) }) : null,
      editActions("upkeep", u, extra)
    ]);
  }

  function sectionShell(id, title, section) {
    var head = el("div", { class: "head" }, [el("h2", { text: title })]);
    if (section && state.canEdit) head.appendChild(btn("+ Add", "primary", function () { openEditor(section, null); }));
    return el("section", { id: id }, [head]);
  }

  function renderAttention() {
    var s = sectionShell("attention", "Needs Attention", null);
    var due = state.hub.upkeep.filter(function (u) { return upkeepState(u); })
      .sort(function (a, b) { return a.due < b.due ? -1 : 1; });
    var pinned = state.hub.notices.filter(function (n) { return n.pinned; });
    if (!due.length && !pinned.length) s.appendChild(el("p", { class: "empty", text: "All clear. Nothing is overdue or due in the next " + SOON_DAYS + " days." }));
    pinned.forEach(function (n) { s.appendChild(noticeCard(n, false)); });
    due.forEach(function (u) { s.appendChild(upkeepCard(u)); });
    return s;
  }

  function noticeCard(n, withActions) {
    return el("div", { class: "card" + (n.pinned ? " pinned" : "") }, [
      el("h3", { text: n.title }),
      n.date ? el("p", { class: "meta", text: fmtDate(n.date) }) : null,
      n.body ? el("p", { text: n.body }) : null,
      withActions ? editActions("notices", n) : null
    ]);
  }

  function renderNotices() {
    var s = sectionShell("notices", "Notices", "notices");
    var items = state.hub.notices.slice().sort(function (a, b) {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (b.date || "") < (a.date || "") ? -1 : 1;
    });
    if (!items.length) s.appendChild(el("p", { class: "empty", text: SECTIONS.notices.empty }));
    items.forEach(function (n) { s.appendChild(noticeCard(n, true)); });
    return s;
  }

  function renderUpkeep() {
    var s = sectionShell("upkeep", "Upkeep", "upkeep");
    var items = state.hub.upkeep.slice().sort(function (a, b) {
      if (!a.due !== !b.due) return a.due ? -1 : 1;
      return a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
    });
    if (!items.length) s.appendChild(el("p", { class: "empty", text: SECTIONS.upkeep.empty }));
    items.forEach(function (u) { s.appendChild(upkeepCard(u)); });
    return s;
  }

  function renderProjects() {
    var s = sectionShell("projects", "Projects", "projects");
    var order = { underway: 0, planned: 1, onhold: 2, done: 3 };
    var items = state.hub.projects.slice().sort(function (a, b) { return order[a.status] - order[b.status]; });
    if (!items.length) s.appendChild(el("p", { class: "empty", text: SECTIONS.projects.empty }));
    items.forEach(function (p) {
      var meta = [];
      if (p.owner) meta.push("Handled by " + p.owner);
      if (p.due) meta.push("Target " + fmtDate(p.due));
      s.appendChild(el("div", { class: "card" }, [
        el("h3", null, [el("span", { class: "badge " + (p.status === "done" ? "done" : ""), text: STATUS_LABEL[p.status] }), p.title]),
        p.next ? el("p", { text: "Next: " + p.next }) : null,
        meta.length ? el("p", { class: "meta", text: meta.join(" · ") }) : null,
        p.notes ? el("p", { text: p.notes }) : null,
        editActions("projects", p)
      ]));
    });
    return s;
  }

  function renderDocs() {
    var s = sectionShell("docs", "Documents", "docs");
    if (!state.hub.docs.length) s.appendChild(el("p", { class: "empty", text: SECTIONS.docs.empty }));
    var grid = el("div", { class: "grid" });
    state.hub.docs.slice().sort(function (a, b) { return (a.category + a.title).localeCompare(b.category + b.title); }).forEach(function (d) {
      var link = d.file
        ? el("a", { href: API + "file/" + encodeURIComponent(d.id), target: "_blank", rel: "noopener", text: d.title })
        : el("a", { href: d.url, target: "_blank", rel: "noopener noreferrer", text: d.title });
      grid.appendChild(el("div", { class: "card" }, [
        d.category ? el("p", { class: "meta", text: d.category }) : null,
        el("h3", null, [link]),
        el("p", { class: "meta", text: d.file ? d.file.name + " (" + fmtSize(d.file.size) + ")" : "Link" }),
        editActions("docs", d)
      ]));
    });
    s.appendChild(grid);
    return s;
  }

  function renderContacts() {
    var s = sectionShell("contacts", "Contacts", "contacts");
    if (!state.hub.contacts.length) s.appendChild(el("p", { class: "empty", text: SECTIONS.contacts.empty }));
    var grid = el("div", { class: "grid" });
    state.hub.contacts.forEach(function (c) {
      var tel = c.phone ? el("a", { href: "tel:" + c.phone.replace(/[^0-9+]/g, ""), text: c.phone }) : null;
      var mail = c.email ? el("a", { href: "mailto:" + c.email, text: c.email }) : null;
      grid.appendChild(el("div", { class: "card" }, [
        el("h3", { text: c.name }),
        c.role ? el("p", { class: "meta", text: c.role }) : null,
        tel ? el("p", null, [tel]) : null,
        mail ? el("p", null, [mail]) : null,
        c.notes ? el("p", { text: c.notes }) : null,
        editActions("contacts", c)
      ]));
    });
    s.appendChild(grid);
    return s;
  }

  function render() {
    var hub = state.hub;
    document.getElementById("siteName").textContent = hub.settings.name;
    document.title = hub.settings.name;
    main.textContent = "";
    if (hub.settings.intro) main.appendChild(el("p", { class: "intro", text: hub.settings.intro }));
    if (state.canEdit) {
      main.appendChild(el("div", { class: "actions" }, [
        btn("Edit page title and intro", "", editSettings)
      ]));
    }
    [renderDocs, renderAttention, renderNotices, renderUpkeep, renderProjects, renderContacts].forEach(function (fn) {
      main.appendChild(fn());
    });
  }

  function editSettings() {
    var name = window.prompt("Page title", state.hub.settings.name);
    if (name === null) return;
    var intro = window.prompt("Short intro shown at the top (leave empty for none)", state.hub.settings.intro);
    if (intro === null) return;
    var hub = JSON.parse(JSON.stringify(state.hub));
    hub.settings = { name: name, intro: intro };
    save(hub).catch(function (e) { window.alert(failMessage(e)); });
  }

  load().catch(function (e) {
    var msg = e.status === 401 || e.status === 403 ? "You're not signed in, or this login doesn't have access." :
      e.status === 503 ? "This site isn't set up yet." : "Couldn't load the page. Try again in a minute.";
    document.getElementById("status").textContent = msg;
  });
})();
