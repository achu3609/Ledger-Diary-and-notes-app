/* ============ Ledger — Notes & Diary ============
   Vanilla JS. No frameworks, no build step, no network required at runtime
   except loading the two Google Fonts on first load.
==================================================== */

const STORE_KEY = "ledgerApp:v1";
const COLORS = ["#1A1A1A","#C1272D","#1F4E8C","#2E7D4F","#B08D57","#5B5F6B"];
const NOTEBOOK_COLORS = ["#C1272D","#1F4E8C","#2E7D4F","#B08D57","#8A5FB0","#5B5F6B"];

/* ---------------- Safe storage wrapper ---------------- */
const Store = {
  load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { console.warn("Storage read failed", e); return null; }
  },
  save(state) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.warn("Storage write failed", e);
      showToast("Couldn't save — storage may be full. Export a backup soon.");
      return false;
    }
  }
};

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function pad2(n) { return String(n).padStart(2, "0"); }
function dateKey(d) { return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`; }
function fmtDateLabel(d) {
  return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
}

/* ---------------- Default state ---------------- */
function defaultState() {
  const nbId = uid();
  return {
    notebooks: [
      { id: nbId, title: "My Notebook", color: NOTEBOOK_COLORS[0], pages: [ { id: uid(), strokes: [] } ] }
    ],
    activeNotebookId: nbId,
    activePageIndex: 0,
    diary: { title: "Diary", entries: {} },
    lastView: "notebook"
  };
}

let state = Store.load() || defaultState();
// migration safety: ensure shape
if (!state.notebooks) state.notebooks = [];
if (!state.diary) state.diary = { entries: {} };
if (!state.diary.title) state.diary.title = "Diary";

let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => Store.save(state), 350);
}
function saveNow() { clearTimeout(saveTimer); Store.save(state); }
document.addEventListener("visibilitychange", () => { if (document.hidden) saveNow(); });

/* ---------------- Toast ---------------- */
let toastTimer = null;
function showToast(msg, ms = 2600) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

/* ---------------- Modal ---------------- */
const modalBackdrop = document.getElementById("modalBackdrop");
const modalEl = document.getElementById("modal");
function closeModal() { modalBackdrop.classList.remove("show"); modalEl.innerHTML = ""; }
modalBackdrop.addEventListener("click", (e) => { if (e.target === modalBackdrop) closeModal(); });

function openConfirm({ title, body, confirmLabel = "Confirm", danger = false, onConfirm }) {
  modalEl.innerHTML = `
    <h3>${title}</h3>
    <p>${body}</p>
    <div class="actions">
      <button class="cancel" id="mCancel">Cancel</button>
      <button class="${danger ? "danger" : "confirm"}" id="mConfirm">${confirmLabel}</button>
    </div>`;
  modalBackdrop.classList.add("show");
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mConfirm").onclick = () => { closeModal(); onConfirm(); };
}

function openNotebookForm({ title = "", color = NOTEBOOK_COLORS[0], heading = "New notebook", onSave }) {
  const swatches = NOTEBOOK_COLORS.map(c =>
    `<span class="swatch nb-swatch${c === color ? " active" : ""}" data-color="${c}" style="background:${c}"></span>`
  ).join("");
  modalEl.innerHTML = `
    <h3>${heading}</h3>
    <p>Give it a name and a spine color.</p>
    <input type="text" id="mTitle" placeholder="Notebook name" value="${title.replace(/"/g, "&quot;")}" maxlength="40" />
    <div class="swatchRow">${swatches}</div>
    <div class="actions">
      <button class="cancel" id="mCancel">Cancel</button>
      <button class="confirm" id="mConfirm">Save</button>
    </div>`;
  modalBackdrop.classList.add("show");
  let chosen = color;
  modalEl.querySelectorAll(".nb-swatch").forEach(sw => {
    sw.addEventListener("click", () => {
      modalEl.querySelectorAll(".nb-swatch").forEach(s => s.classList.remove("active"));
      sw.classList.add("active");
      chosen = sw.dataset.color;
    });
  });
  const input = document.getElementById("mTitle");
  input.focus();
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mConfirm").onclick = () => {
    const t = input.value.trim() || "Untitled";
    closeModal();
    onSave(t, chosen);
  };
}

function openDiaryRenameForm() {
  modalEl.innerHTML = `
    <h3>Rename diary</h3>
    <p>This just changes the label — your entries stay exactly as they are.</p>
    <input type="text" id="mDiaryTitle" placeholder="Diary name" value="${escapeHtml(state.diary.title || "Diary")}" maxlength="30" />
    <div class="actions">
      <button class="cancel" id="mCancel">Cancel</button>
      <button class="confirm" id="mConfirm">Save</button>
    </div>`;
  modalBackdrop.classList.add("show");
  const input = document.getElementById("mDiaryTitle");
  input.focus();
  input.select();
  document.getElementById("mCancel").onclick = closeModal;
  document.getElementById("mConfirm").onclick = () => {
    const t = input.value.trim() || "Diary";
    state.diary.title = t;
    saveSoon();
    closeModal();
    renderShelf();
    if (currentView === "diary") { docName.textContent = t; }
  };
}

/* ---------------- Drawing engine ---------------- */
class Surface {
  constructor(canvas, tool) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.tool = tool; // shared { get:()=>({tool,color,width}) }
    this.strokes = [];
    this.redoStack = [];
    this.current = null;
    this.prevPoint = null;
    this.w = 0; this.h = 0;
    this.onChange = null;
    this._bind();
  }

  setStrokes(strokes) {
    this.strokes = strokes || [];
    this.redoStack = [];
    this.render();
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const newW = Math.max(1, Math.round(rect.width));
    const newH = Math.max(1, Math.round(rect.height));
    if (this.w > 0 && this.h > 0 && (newW !== this.w || newH !== this.h)) {
      const sx = newW / this.w, sy = newH / this.h;
      this.strokes.forEach(s => s.points.forEach(p => { p[0] *= sx; p[1] *= sy; }));
    }
    this.w = newW; this.h = newH;
    this.canvas.width = Math.round(newW * dpr);
    this.canvas.height = Math.round(newH * dpr);
    this.canvas.style.width = newW + "px";
    this.canvas.style.height = newH + "px";
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  render() {
    this.ctx.clearRect(0, 0, this.w, this.h);
    for (const s of this.strokes) this._drawFull(s);
  }

  _drawFull(s) {
    const ctx = this.ctx;
    if (!s.points.length) return;
    ctx.globalCompositeOperation = s.tool === "eraser" ? "destination-out" : "source-over";
    ctx.globalAlpha = s.tool === "highlighter" ? 0.35 : 1;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (s.points.length === 1) {
      ctx.beginPath();
      ctx.arc(s.points[0][0], s.points[0][1], s.width / 2, 0, Math.PI * 2);
      ctx.fillStyle = s.color;
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(s.points[0][0], s.points[0][1]);
      for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i][0], s.points[i][1]);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  _segment(a, b, s) {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = s.tool === "eraser" ? "destination-out" : "source-over";
    ctx.globalAlpha = s.tool === "highlighter" ? 0.35 : 1;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  _pos(e) {
    const rect = this.canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  _bind() {
    const down = (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      this.canvas.setPointerCapture && this.canvas.setPointerCapture(e.pointerId);
      const t = this.tool.get();
      const p = this._pos(e);
      this.current = { tool: t.tool, color: t.color, width: t.tool === "eraser" ? Math.max(t.width * 2.2, 14) : t.width, points: [p] };
      this.prevPoint = p;
      this._drawFull(this.current);
    };
    const move = (e) => {
      if (!this.current) return;
      e.preventDefault();
      const p = this._pos(e);
      this._segment(this.prevPoint, p, this.current);
      this.current.points.push(p);
      this.prevPoint = p;
    };
    const up = (e) => {
      if (!this.current) return;
      this.strokes.push(this.current);
      this.redoStack = [];
      this.current = null;
      this.prevPoint = null;
      this.onChange && this.onChange();
    };
    this.canvas.addEventListener("pointerdown", down);
    this.canvas.addEventListener("pointermove", move);
    this.canvas.addEventListener("pointerup", up);
    this.canvas.addEventListener("pointercancel", up);
    this.canvas.addEventListener("pointerleave", (e) => { if (this.current) up(e); });
  }

  undo() {
    if (!this.strokes.length) return;
    this.redoStack.push(this.strokes.pop());
    this.render();
    this.onChange && this.onChange();
  }
  redo() {
    if (!this.redoStack.length) return;
    this.strokes.push(this.redoStack.pop());
    this.render();
    this.onChange && this.onChange();
  }
  clear() {
    if (!this.strokes.length) return;
    this.strokes = [];
    this.redoStack = [];
    this.render();
    this.onChange && this.onChange();
  }
}

/* Shared tool state used by whichever surface is active */
const toolState = { tool: "pen", color: "#1A1A1A", width: 3 };
const toolAccessor = { get: () => toolState };

/* ---------------- DOM refs ---------------- */
const sidebar = document.getElementById("sidebar");
const backdrop = document.getElementById("backdrop");
const shelfList = document.getElementById("shelfList");
const canvasWrap = document.getElementById("canvasWrap");
const pageCanvasEl = document.getElementById("pageCanvas");
const emptyState = document.getElementById("emptyState");
const diaryView = document.getElementById("diaryView");
const pageStrip = document.getElementById("pageStrip");
const toolbar = document.getElementById("toolbar");
const docName = document.getElementById("docName");
const docSub = document.getElementById("docSub");
const pageIndicator = document.getElementById("pageIndicator");

const pageSurface = new Surface(pageCanvasEl, toolAccessor);
const diaryCanvasEl = document.getElementById("diaryCanvas");
const diarySurface = new Surface(diaryCanvasEl, toolAccessor);

let activeSurface = pageSurface;
let currentView = "notebook"; // 'notebook' | 'diary' | 'empty'
let diaryDate = new Date();

/* ---------------- Rendering: shelf ---------------- */
function renderShelf() {
  shelfList.innerHTML = "";

  const diaryEntryCount = Object.keys(state.diary.entries).length;
  const diaryEl = document.createElement("div");
  diaryEl.className = "spine diary";
  diaryEl.innerHTML = `
    <span class="dot" style="background:#C1272D"></span>
    <span class="meta"><span class="name">${escapeHtml(state.diary.title || "Diary")}</span><br/><span class="count">${diaryEntryCount} ${diaryEntryCount === 1 ? "entry" : "entries"}</span></span>
    <span class="kebab">⋯</span>`;
  diaryEl.addEventListener("click", (e) => {
    if (e.target.classList.contains("kebab")) return;
    openDiary(new Date()); closeSidebar();
  });
  diaryEl.querySelector(".kebab").addEventListener("click", (e) => { e.stopPropagation(); openDiaryRenameForm(); });
  shelfList.appendChild(diaryEl);

  state.notebooks.forEach(nb => {
    const el = document.createElement("div");
    el.className = "spine" + (nb.id === state.activeNotebookId && currentView === "notebook" ? " active" : "");
    el.innerHTML = `
      <span class="dot" style="background:${nb.color}"></span>
      <span class="meta"><span class="name">${escapeHtml(nb.title)}</span><br/><span class="count">${nb.pages.length} ${nb.pages.length === 1 ? "page" : "pages"}</span></span>
      <span class="kebab">⋯</span>`;
    el.addEventListener("click", (e) => {
      if (e.target.classList.contains("kebab")) return openNotebookMenu(nb);
      openNotebook(nb.id);
      closeSidebar();
    });
    el.querySelector(".kebab").addEventListener("click", (e) => { e.stopPropagation(); openNotebookMenu(nb); });
    shelfList.appendChild(el);
  });
}

function escapeHtml(s) { return s.replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }

function openNotebookMenu(nb) {
  modalEl.innerHTML = `
    <h3>${escapeHtml(nb.title)}</h3>
    <p>${nb.pages.length} ${nb.pages.length === 1 ? "page" : "pages"}</p>
    <div class="actions" style="justify-content:flex-start; flex-wrap:wrap;">
      <button class="confirm" id="mRename">Rename / recolor</button>
      <button class="danger" id="mDelete">Delete notebook</button>
    </div>
    <div class="actions"><button class="cancel" id="mCancel2">Close</button></div>`;
  modalBackdrop.classList.add("show");
  document.getElementById("mCancel2").onclick = closeModal;
  document.getElementById("mRename").onclick = () => {
    closeModal();
    openNotebookForm({
      title: nb.title, color: nb.color, heading: "Edit notebook",
      onSave: (t, c) => { nb.title = t; nb.color = c; saveSoon(); renderShelf(); if (nb.id === state.activeNotebookId) updateDocHeader(); }
    });
  };
  document.getElementById("mDelete").onclick = () => {
    closeModal();
    openConfirm({
      title: "Delete this notebook?",
      body: `"${escapeHtml(nb.title)}" and all its pages will be permanently deleted from this device.`,
      confirmLabel: "Delete", danger: true,
      onConfirm: () => {
        state.notebooks = state.notebooks.filter(n => n.id !== nb.id);
        if (state.activeNotebookId === nb.id) {
          state.activeNotebookId = state.notebooks[0]?.id || null;
          state.activePageIndex = 0;
        }
        saveSoon(); renderShelf(); refreshMainView();
      }
    });
  };
}

/* ---------------- View switching ---------------- */
function closeSidebar() { sidebar.classList.remove("open"); backdrop.classList.remove("show"); }
function openSidebar() { sidebar.classList.add("open"); backdrop.classList.add("show"); }

function refreshMainView() {
  const nb = state.notebooks.find(n => n.id === state.activeNotebookId);
  if (currentView === "diary") return showDiary();
  if (!nb) return showEmpty();
  showNotebook(nb);
}

function showEmpty() {
  currentView = "empty";
  canvasWrap.style.display = "none";
  diaryView.classList.remove("show");
  emptyState.classList.add("show");
  toolbar.style.display = "none";
  pageStrip.style.visibility = "hidden";
  docName.textContent = "—"; docSub.textContent = "";
}

function showNotebook(nb) {
  currentView = "notebook";
  state.activeNotebookId = nb.id;
  if (state.activePageIndex >= nb.pages.length) state.activePageIndex = 0;
  emptyState.classList.remove("show");
  diaryView.classList.remove("show");
  canvasWrap.style.display = "block";
  toolbar.style.display = "flex";
  pageStrip.style.visibility = "visible";
  activeSurface = pageSurface;
  const page = nb.pages[state.activePageIndex];
  pageSurface.onChange = () => saveSoon();
  pageSurface.setStrokes(page.strokes);
  requestAnimationFrame(() => pageSurface.resize());
  updateDocHeader();
  updatePageIndicator();
  renderShelf();
}

function updateDocHeader() {
  const nb = state.notebooks.find(n => n.id === state.activeNotebookId);
  if (!nb) return;
  docName.textContent = nb.title;
  docSub.textContent = "notebook";
  docName.style.cursor = "";
  docName.onclick = null;
}
function updatePageIndicator() {
  const nb = state.notebooks.find(n => n.id === state.activeNotebookId);
  if (!nb) return;
  pageIndicator.textContent = `${pad2(state.activePageIndex + 1)} / ${pad2(nb.pages.length)}`;
}

function openNotebook(id) {
  state.activeNotebookId = id;
  state.activePageIndex = 0;
  state.lastView = "notebook";
  saveSoon();
  refreshMainView();
}

/* ---------------- Diary ---------------- */
function openDiary(date) {
  currentView = "diary";
  diaryDate = date;
  state.lastView = "diary";
  saveSoon();
  showDiary();
}

function showDiary() {
  currentView = "diary";
  emptyState.classList.remove("show");
  canvasWrap.style.display = "none";
  diaryView.classList.add("show");
  toolbar.style.display = "flex";
  pageStrip.style.visibility = "hidden";
  docName.textContent = state.diary.title || "Diary";
  docSub.textContent = "daily journal — tap name to rename";
  docName.style.cursor = "pointer";
  docName.onclick = openDiaryRenameForm;
  activeSurface = diarySurface;

  const key = dateKey(diaryDate);
  const entry = state.diary.entries[key] || { text: "", strokes: [], sketchOpen: false };
  document.getElementById("diaryWeekday").textContent = diaryDate.toLocaleDateString(undefined, { weekday: "long" });
  document.getElementById("diaryDate").textContent = fmtDateLabel(diaryDate);
  const ta = document.getElementById("diaryText");
  ta.value = entry.text;

  const sketchWrap = document.getElementById("diarySketchWrap");
  sketchWrap.classList.toggle("open", !!entry.sketchOpen);
  diarySurface.onChange = () => saveDiaryEntry();
  diarySurface.setStrokes(entry.strokes);
  if (entry.sketchOpen) requestAnimationFrame(() => diarySurface.resize());

  renderShelf();
}

function ensureDiaryEntry() {
  const key = dateKey(diaryDate);
  if (!state.diary.entries[key]) state.diary.entries[key] = { text: "", strokes: [], sketchOpen: false };
  return state.diary.entries[key];
}
function saveDiaryEntry() {
  const key = dateKey(diaryDate);
  const text = document.getElementById("diaryText").value;
  const sketchOpen = document.getElementById("diarySketchWrap").classList.contains("open");
  const hasContent = text.trim().length > 0 || diarySurface.strokes.length > 0;
  if (!hasContent) { delete state.diary.entries[key]; }
  else state.diary.entries[key] = { text, strokes: diarySurface.strokes, sketchOpen };
  saveSoon();
}

/* ---------------- Toolbar wiring ---------------- */
function setTool(tool) {
  toolState.tool = tool;
  document.querySelectorAll(".tool[data-tool]").forEach(b => b.classList.toggle("active", b.dataset.tool === tool));
}
document.getElementById("toolPen").addEventListener("click", () => setTool("pen"));
document.getElementById("toolHi").addEventListener("click", () => setTool("highlighter"));
document.getElementById("toolEraser").addEventListener("click", () => setTool("eraser"));

document.getElementById("btnUndo").addEventListener("click", () => activeSurface.undo());
document.getElementById("btnRedo").addEventListener("click", () => activeSurface.redo());

document.getElementById("btnClearPage").addEventListener("click", () => {
  openConfirm({
    title: "Clear this page?", body: "This wipes the current page's ink. You can undo right after if it was a mistake.",
    confirmLabel: "Clear", danger: true,
    onConfirm: () => activeSurface.clear()
  });
});

const popover = document.getElementById("popover");
const currentColorDot = document.getElementById("currentColorDot");
document.getElementById("btnColorSwatch").addEventListener("click", (e) => {
  e.stopPropagation();
  popover.classList.toggle("show");
});
popover.querySelectorAll(".swatch").forEach(sw => {
  sw.addEventListener("click", () => {
    toolState.color = sw.dataset.color;
    currentColorDot.style.background = sw.dataset.color;
    popover.querySelectorAll(".swatch").forEach(s => s.classList.remove("active"));
    sw.classList.add("active");
  });
});
document.getElementById("widthSlider").addEventListener("input", (e) => { toolState.width = Number(e.target.value); });
document.addEventListener("pointerdown", (e) => {
  if (!popover.contains(e.target) && e.target.id !== "btnColorSwatch") popover.classList.remove("show");
});

/* ---------------- Sidebar / menu wiring ---------------- */
document.getElementById("btnMenu").addEventListener("click", () => sidebar.classList.contains("open") ? closeSidebar() : openSidebar());
backdrop.addEventListener("click", closeSidebar);

document.getElementById("btnNewNotebook").addEventListener("click", () => {
  openNotebookForm({
    heading: "New notebook",
    onSave: (title, color) => {
      const nb = { id: uid(), title, color, pages: [{ id: uid(), strokes: [] }] };
      state.notebooks.push(nb);
      state.activeNotebookId = nb.id;
      state.activePageIndex = 0;
      saveSoon();
      renderShelf();
      refreshMainView();
      closeSidebar();
    }
  });
});

document.getElementById("emptyOpenDiary").addEventListener("click", () => openDiary(new Date()));

/* ---------------- Page navigation ---------------- */
document.getElementById("btnPrevPage").addEventListener("click", () => {
  const nb = state.notebooks.find(n => n.id === state.activeNotebookId);
  if (!nb || state.activePageIndex === 0) return;
  state.activePageIndex--; saveSoon(); showNotebook(nb);
});
document.getElementById("btnNextPage").addEventListener("click", () => {
  const nb = state.notebooks.find(n => n.id === state.activeNotebookId);
  if (!nb || state.activePageIndex >= nb.pages.length - 1) return;
  state.activePageIndex++; saveSoon(); showNotebook(nb);
});
document.getElementById("btnAddPage").addEventListener("click", () => {
  const nb = state.notebooks.find(n => n.id === state.activeNotebookId);
  if (!nb) return;
  nb.pages.push({ id: uid(), strokes: [] });
  state.activePageIndex = nb.pages.length - 1;
  saveSoon(); showNotebook(nb);
});

/* ---------------- More menu (delete page / export page) ---------------- */
document.getElementById("btnMore").addEventListener("click", () => {
  if (currentView !== "notebook") {
    return openConfirm({ title: "Diary", body: "Nothing extra here yet — use the shelf to switch to a notebook for page options.", confirmLabel: "OK", onConfirm: () => {} });
  }
  const nb = state.notebooks.find(n => n.id === state.activeNotebookId);
  if (!nb) return;
  modalEl.innerHTML = `
    <h3>Page options</h3>
    <p>Page ${state.activePageIndex + 1} of ${nb.pages.length}</p>
    <div class="actions" style="justify-content:flex-start; flex-wrap:wrap;">
      <button class="confirm" id="mExportPng">Export page as image</button>
      <button class="danger" id="mDeletePage">Delete this page</button>
    </div>
    <div class="actions"><button class="cancel" id="mCancel3">Close</button></div>`;
  modalBackdrop.classList.add("show");
  document.getElementById("mCancel3").onclick = closeModal;
  document.getElementById("mExportPng").onclick = () => { closeModal(); exportPageImage(); };
  document.getElementById("mDeletePage").onclick = () => {
    closeModal();
    openConfirm({
      title: "Delete this page?", body: "This can't be undone.", confirmLabel: "Delete", danger: true,
      onConfirm: () => {
        if (nb.pages.length === 1) { nb.pages[0].strokes = []; }
        else { nb.pages.splice(state.activePageIndex, 1); if (state.activePageIndex >= nb.pages.length) state.activePageIndex = nb.pages.length - 1; }
        saveSoon(); showNotebook(nb);
      }
    });
  };
});

function exportPageImage() {
  pageCanvasEl.toBlob((blob) => {
    if (!blob) return showToast("Couldn't export this page.");
    const nb = state.notebooks.find(n => n.id === state.activeNotebookId);
    const filename = `${(nb?.title || "page").replace(/[^a-z0-9]+/gi, "-")}-p${state.activePageIndex + 1}.png`;
    shareOrDownload(blob, filename, "image/png", "Page image ready");
  }, "image/png");
}

/* ---------------- Diary UI wiring ---------------- */
document.getElementById("diaryText").addEventListener("input", () => saveDiaryEntry());
document.getElementById("btnDiaryPrev").addEventListener("click", () => { saveDiaryEntry(); diaryDate.setDate(diaryDate.getDate() - 1); showDiary(); });
document.getElementById("btnDiaryNext").addEventListener("click", () => { saveDiaryEntry(); diaryDate.setDate(diaryDate.getDate() + 1); showDiary(); });
document.getElementById("btnDiaryToday").addEventListener("click", () => { saveDiaryEntry(); diaryDate = new Date(); showDiary(); });
document.getElementById("diarySketchToggle").addEventListener("click", () => {
  const wrap = document.getElementById("diarySketchWrap");
  wrap.classList.toggle("open");
  if (wrap.classList.contains("open")) requestAnimationFrame(() => diarySurface.resize());
  saveDiaryEntry();
});

/* ---------------- Backup (Drive) + Restore ---------------- */
function gatherBackupBlob() {
  const payload = { app: "ledger", version: 1, exportedAt: new Date().toISOString(), state };
  return new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
}

async function shareOrDownload(blob, filename, mime, successMsg) {
  try {
    const file = new File([blob], filename, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      showToast(successMsg);
      return;
    }
  } catch (err) {
    if (err && err.name === "AbortError") return; // user cancelled share sheet
    // fall through to download
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  showToast("Saved to your downloads — share it into Drive from there.");
}

function runBackup() {
  saveNow();
  const blob = gatherBackupBlob();
  const filename = `ledger-backup-${dateKey(new Date())}.json`;
  shareOrDownload(blob, filename, "application/json", "Backup ready — choose Drive in the share sheet");
}
document.getElementById("btnBackupSidebar").addEventListener("click", runBackup);

const restoreInput = document.createElement("input");
restoreInput.type = "file";
restoreInput.accept = "application/json";
restoreInput.style.display = "none";
document.body.appendChild(restoreInput);
document.getElementById("btnRestoreSidebar").addEventListener("click", () => restoreInput.click());
restoreInput.addEventListener("change", () => {
  const file = restoreInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    let parsed;
    try { parsed = JSON.parse(reader.result); } catch { return showToast("That file isn't a valid backup."); }
    const incoming = parsed.state || parsed; // tolerate raw state or wrapped payload
    if (!incoming || !Array.isArray(incoming.notebooks)) return showToast("That file isn't a valid backup.");
    openConfirm({
      title: "Restore this backup?",
      body: "This replaces every notebook and diary entry currently on this device. This can't be undone.",
      confirmLabel: "Restore", danger: true,
      onConfirm: () => {
        state = incoming;
        if (!state.diary) state.diary = { entries: {} };
        saveNow();
        state.activePageIndex = 0;
        renderShelf();
        refreshMainView();
        closeSidebar();
        showToast("Backup restored.");
      }
    });
  };
  reader.readAsText(file);
  restoreInput.value = "";
});

/* ---------------- Resize ---------------- */
window.addEventListener("resize", () => {
  if (currentView === "notebook") pageSurface.resize();
  if (currentView === "diary" && document.getElementById("diarySketchWrap").classList.contains("open")) diarySurface.resize();
});

/* ---------------- Boot ---------------- */
function boot() {
  renderShelf();
  if (state.lastView === "diary") openDiary(new Date());
  else refreshMainView();

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
boot();
