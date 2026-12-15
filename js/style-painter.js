/**
 * Copy Style, Paste Style, Interactive Style Painter, and Persistent Default Styles
 * (including all 16 PDF blend modes).
 */
import { state, pushHistory, notify } from './state.js';

const DEFAULT_STYLE_KEY = 'rsn_pdf_style_defaults_v1';

const STYLE_KEYS = [
  'color', 'fillColor', 'fillOpacity', 'lineWidth', 'lineStyle',
  'fontFamily', 'fontSize', 'fontBold', 'fontItalic', 'textOpacity',
  'blendMode', 'arrowHead', 'arrowSize', 'cloudArc',
];

const STATE_KEY_MAP = {
  color: 'strokeColor',
};

export function extractStyle(m) {
  const out = {};
  for (const k of STYLE_KEYS) {
    const sk = STATE_KEY_MAP[k] || k;
    out[k] = m[k] !== undefined ? m[k] : state[sk];
  }
  return out;
}

export function applyStyleToMarkup(m, styleObj) {
  if (!m || !styleObj || m.locked) return false;
  for (const k of STYLE_KEYS) {
    if (styleObj[k] !== undefined) m[k] = styleObj[k];
  }
  return true;
}

function getSelectedTargets() {
  const ids = state.selectedIds?.length
    ? state.selectedIds
    : (state.selectedId ? [state.selectedId] : []);
  return state.markups.filter((m) => ids.includes(m.id));
}

function setHint(msg) {
  const el = document.getElementById('tool-hint');
  if (el) el.textContent = msg;
}

export function copySelectedStyle() {
  const targets = getSelectedTargets();
  if (!targets.length) return false;
  state.copiedStyle = extractStyle(targets[0]);
  syncStyleButtons();
  setHint(`Style copied from ${targets[0].type.toUpperCase()} (${state.copiedStyle.blendMode || 'normal'}). Select another markup and Paste Style or use Paint.`);
  return true;
}

export function pasteStyleToSelected() {
  if (!state.copiedStyle) return false;
  const targets = getSelectedTargets().filter((m) => !m.locked);
  if (!targets.length) return false;
  pushHistory();
  for (const m of targets) applyStyleToMarkup(m, state.copiedStyle);
  notify();
  setHint(`Applied copied style to ${targets.length} markup${targets.length > 1 ? 's' : ''}.`);
  return true;
}

export function toggleStylePainter() {
  if (state.stylePaintActive) {
    state.stylePaintActive = false;
    syncStyleButtons();
    notify();
    return;
  }
  if (!state.copiedStyle && !copySelectedStyle()) {
    setHint('Select a markup first to copy its style, then click Paint Style.');
    return;
  }
  state.stylePaintActive = true;
  state.activeTool = 'select';
  syncStyleButtons();
  notify();
  setHint('Style Painter active: click any markup on the sheet to paint the copied style (Esc to exit).');
}

export function paintMarkupWithCopiedStyle(markup) {
  if (!state.stylePaintActive || !state.copiedStyle || !markup || markup.locked) return false;
  pushHistory();
  applyStyleToMarkup(markup, state.copiedStyle);
  state.stylePaintActive = false;
  state.selectedIds = [markup.id];
  state.selectedId = markup.id;
  syncStyleButtons();
  notify();
  setHint(`Painted style onto ${markup.type.toUpperCase()}.`);
  return true;
}

export function saveCurrentAsDefaultStyle() {
  const targets = getSelectedTargets();
  if (targets.length) {
    const s = extractStyle(targets[0]);
    for (const k of STYLE_KEYS) {
      const sk = STATE_KEY_MAP[k] || k;
      if (s[k] !== undefined) state[sk] = s[k];
    }
  }
  const payload = {};
  for (const k of STYLE_KEYS) {
    const sk = STATE_KEY_MAP[k] || k;
    payload[sk] = state[sk];
  }
  try {
    localStorage.setItem(DEFAULT_STYLE_KEY, JSON.stringify(payload));
  } catch { /* ignore storage quota */ }
  syncDefaultControls();
  notify();
  setHint(`Saved current properties & blend mode (${state.blendMode || 'normal'}) as tool defaults.`);
}

export function loadSavedDefaultStyle() {
  try {
    const raw = localStorage.getItem(DEFAULT_STYLE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    for (const k of STYLE_KEYS) {
      const sk = STATE_KEY_MAP[k] || k;
      if (saved[sk] !== undefined) state[sk] = saved[sk];
    }
  } catch { /* ignore */ }
  syncDefaultControls();
}

function syncDefaultControls() {
  const setVal = (id, val) => { const el = document.getElementById(id); if (el && val !== undefined) el.value = String(val); };
  setVal('prop-color', state.strokeColor);
  setVal('prop-fill-color', state.fillColor);
  setVal('prop-fill-opacity', Math.round((state.fillOpacity ?? 0.12) * 100));
  setVal('prop-text-opacity', Math.round((state.textOpacity ?? 1) * 100));
  setVal('prop-width', state.lineWidth);
  setVal('prop-line-style', state.lineStyle);
  setVal('prop-font-family', state.fontFamily);
  setVal('prop-font-size', state.fontSize);
  setVal('prop-arrow-head', state.arrowHead);
  setVal('prop-arrow-size', state.arrowSize);
  setVal('prop-cloud-arc', state.cloudArc);
  setVal('prop-blend-mode', state.blendMode || 'normal');
  document.getElementById('prop-font-bold')?.classList.toggle('active', Boolean(state.fontBold));
  document.getElementById('prop-font-italic')?.classList.toggle('active', Boolean(state.fontItalic));
}

export function syncStyleButtons() {
  const hasSel = getSelectedTargets().length > 0;
  const hasCopied = Boolean(state.copiedStyle);
  const copyBtn = document.getElementById('btn-copy-style');
  const pasteBtn = document.getElementById('btn-paste-style');
  const paintBtn = document.getElementById('btn-paint-style');
  if (copyBtn) copyBtn.disabled = !hasSel;
  if (pasteBtn) pasteBtn.disabled = !hasSel || !hasCopied;
  if (paintBtn) {
    paintBtn.disabled = !hasSel && !hasCopied;
    paintBtn.classList.toggle('active', Boolean(state.stylePaintActive));
  }
}

export function initStylePainter() {
  loadSavedDefaultStyle();
  document.getElementById('btn-copy-style')?.addEventListener('click', copySelectedStyle);
  document.getElementById('btn-paste-style')?.addEventListener('click', pasteStyleToSelected);
  document.getElementById('btn-paint-style')?.addEventListener('click', toggleStylePainter);
  document.getElementById('btn-set-default-style')?.addEventListener('click', saveCurrentAsDefaultStyle);
  syncStyleButtons();
}
