/**
 * Markup Selection, Multi-Select (Shift+Click), Grouping (Ctrl+G),
 * Z-Order Arrange, Locking, Arbitrary Rotation, Flip, and Multi-Clipboard.
 */
import { state, pushHistory, notify } from './state.js';

export function getSelectedIds() {
  if (state.selectedIds?.length) return state.selectedIds;
  return state.selectedId ? [state.selectedId] : [];
}

export function getSelectedMarkups() {
  const idSet = new Set(getSelectedIds());
  return state.markups.filter((m) => idSet.has(m.id));
}

export function setSelection(ids) {
  const clean = [...new Set(ids.filter(Boolean))];
  state.selectedIds = clean;
  state.selectedId = clean[0] || null;
}

export function selectMarkupWithModifiers(hit, shiftKey) {
  if (!hit) {
    if (!shiftKey) setSelection([]);
    return;
  }
  const hitIds = hit.groupId
    ? state.markups.filter((m) => m.page === state.currentPage && m.groupId === hit.groupId).map((m) => m.id)
    : [hit.id];

  if (shiftKey) {
    const cur = getSelectedIds();
    const isAlready = cur.includes(hit.id);
    setSelection(isAlready ? cur.filter((id) => !hitIds.includes(id)) : [...cur, ...hitIds]);
  } else {
    setSelection(hitIds);
  }
}

function getCentroid(items) {
  const allPts = items.flatMap((m) => m.points || []);
  if (!allPts.length) return { x: 0, y: 0 };
  const sx = allPts.reduce((s, p) => s + p.x, 0);
  const sy = allPts.reduce((s, p) => s + p.y, 0);
  return { x: sx / allPts.length, y: sy / allPts.length };
}

export function rotateSelectedBy(deg) {
  const items = getSelectedMarkups().filter((m) => !m.locked && m.points?.length);
  if (!items.length || !Number.isFinite(deg)) return;
  pushHistory();
  const { x: cx, y: cy } = getCentroid(items);
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (const m of items) {
    m.points = m.points.map((p) => {
      const dx = p.x - cx;
      const dy = p.y - cy;
      return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
    });
    m.rotation = ((m.rotation || 0) + deg + 360) % 360;
  }
  notify();
}

export function flipSelected(axis) {
  const items = getSelectedMarkups().filter((m) => !m.locked && m.points?.length);
  if (!items.length) return;
  pushHistory();
  const { x: cx, y: cy } = getCentroid(items);
  for (const m of items) {
    m.points = m.points.map((p) => (
      axis === 'h' ? { x: 2 * cx - p.x, y: p.y } : { x: p.x, y: 2 * cy - p.y }
    ));
    if (m.type === 'arc') m.arcSweep = m.arcSweep === 0 ? 1 : 0;
  }
  notify();
}

export function duplicateSelected() {
  const items = getSelectedMarkups().filter((m) => m.points?.length);
  if (!items.length) return;
  pushHistory();
  const newIds = [];
  for (const m of items) {
    const copy = JSON.parse(JSON.stringify(m));
    copy.id = crypto.randomUUID();
    copy.locked = false;
    copy.points = copy.points.map((p) => ({ x: p.x + 18, y: p.y + 18 }));
    state.markups.push(copy);
    newIds.push(copy.id);
  }
  setSelection(newIds);
  notify();
}

export function copySelectionToClipboard() {
  const items = getSelectedMarkups();
  if (!items.length) return;
  state.clipboardMarkup = JSON.parse(JSON.stringify(items));
}

export function cutSelectionToClipboard() {
  const items = getSelectedMarkups().filter((m) => !m.locked);
  if (!items.length) return;
  pushHistory();
  state.clipboardMarkup = JSON.parse(JSON.stringify(items));
  const cutSet = new Set(items.map((m) => m.id));
  state.markups = state.markups.filter((m) => !cutSet.has(m.id));
  setSelection([]);
  notify();
}

export function pasteClipboardSelection() {
  if (!state.clipboardMarkup) return;
  const list = Array.isArray(state.clipboardMarkup) ? state.clipboardMarkup : [state.clipboardMarkup];
  if (!list.length) return;
  pushHistory();
  const newIds = [];
  for (const raw of list) {
    const copy = JSON.parse(JSON.stringify(raw));
    copy.id = crypto.randomUUID();
    copy.page = state.currentPage;
    copy.locked = false;
    copy.points = (copy.points || []).map((p) => ({ x: p.x + 15, y: p.y + 15 }));
    state.markups.push(copy);
    newIds.push(copy.id);
  }
  setSelection(newIds);
  notify();
}

export function shiftZOrder(direction) {
  const idSet = new Set(getSelectedIds());
  if (!idSet.size) return;
  pushHistory();
  if (direction === 'forward') {
    for (let i = state.markups.length - 2; i >= 0; i--) {
      if (idSet.has(state.markups[i].id) && !idSet.has(state.markups[i + 1].id)) {
        [state.markups[i], state.markups[i + 1]] = [state.markups[i + 1], state.markups[i]];
      }
    }
  } else {
    for (let i = 1; i < state.markups.length; i++) {
      if (idSet.has(state.markups[i].id) && !idSet.has(state.markups[i - 1].id)) {
        [state.markups[i], state.markups[i - 1]] = [state.markups[i - 1], state.markups[i]];
      }
    }
  }
  notify();
}

export function toggleLockSelected() {
  const items = getSelectedMarkups();
  if (!items.length) return;
  pushHistory();
  const nextLocked = !items.every((m) => m.locked);
  for (const m of items) m.locked = nextLocked;
  notify();
}

export function groupSelected() {
  const items = getSelectedMarkups();
  if (items.length < 2) return;
  pushHistory();
  const gid = `grp-${crypto.randomUUID().slice(0, 8)}`;
  for (const m of items) m.groupId = gid;
  notify();
}

export function ungroupSelected() {
  const items = getSelectedMarkups().filter((m) => m.groupId);
  if (!items.length) return;
  pushHistory();
  for (const m of items) delete m.groupId;
  notify();
}

export function initMarkupArrange() {
  document.getElementById('mod-rot-cw')?.addEventListener('click', () => rotateSelectedBy(90));
  document.getElementById('mod-rot-ccw')?.addEventListener('click', () => rotateSelectedBy(-90));
  document.getElementById('mod-rot-apply')?.addEventListener('click', () => {
    const deg = Number(document.getElementById('mod-rot-deg')?.value);
    if (Number.isFinite(deg) && deg !== 0) rotateSelectedBy(deg);
  });
  document.getElementById('mod-flip-h')?.addEventListener('click', () => flipSelected('h'));
  document.getElementById('mod-flip-v')?.addEventListener('click', () => flipSelected('v'));
  document.getElementById('mod-duplicate')?.addEventListener('click', duplicateSelected);
  document.getElementById('mod-bring-fwd')?.addEventListener('click', () => shiftZOrder('forward'));
  document.getElementById('mod-send-back')?.addEventListener('click', () => shiftZOrder('backward'));
  document.getElementById('mod-lock')?.addEventListener('click', toggleLockSelected);
  document.getElementById('mod-group')?.addEventListener('click', groupSelected);
  document.getElementById('mod-ungroup')?.addEventListener('click', ungroupSelected);
  document.getElementById('clip-copy')?.addEventListener('click', copySelectionToClipboard);
  document.getElementById('clip-cut')?.addEventListener('click', cutSelectionToClipboard);
  document.getElementById('clip-paste')?.addEventListener('click', pasteClipboardSelection);
}
