/**
 * Viewport preferences: Default Page Display on open (Fit Page, Fit Width, Custom Zoom)
 * and Spacebar momentary canvas panning (Open PDF Studio v2026.47 - v2026.48.29 parity).
 */
import { state } from './state.js';

const PREF_KEY = 'rsn_page_display_pref';
const CUSTOM_KEY = 'rsn_page_display_custom_zoom';

export function getPageDisplayPref() {
  const mode = localStorage.getItem(PREF_KEY) || 'fit-width';
  const customPct = Math.max(15, Math.min(1200, Number(localStorage.getItem(CUSTOM_KEY)) || 100));
  return { mode, customPct };
}

export function setPageDisplayPref(mode, customPct) {
  localStorage.setItem(PREF_KEY, mode || 'fit-width');
  if (customPct != null && Number.isFinite(Number(customPct))) {
    const clamped = Math.max(15, Math.min(1200, Math.round(Number(customPct))));
    localStorage.setItem(CUSTOM_KEY, String(clamped));
  }
}

export async function applyDefaultPageDisplay(scrollerEl, renderCurrentPage, fitPageWidth, fitWholePage) {
  const { mode, customPct } = getPageDisplayPref();
  if (mode === 'fit-page' && scrollerEl) {
    await fitWholePage(scrollerEl);
    return;
  }
  if (mode === 'fit-width' && scrollerEl) {
    await fitPageWidth(scrollerEl);
    return;
  }
  if (mode === 'custom') {
    state.zoom = Math.max(0.15, Math.min(12, customPct / 100));
  } else if (Number(mode) > 0) {
    state.zoom = Math.max(0.15, Math.min(12, Number(mode)));
  }
  await renderCurrentPage();
}

export function initViewportPrefs(scrollerEl, renderCurrentPage, fitPageWidth, fitWholePage) {
  const sel = document.getElementById('layout-default-display');
  const customInput = document.getElementById('layout-default-zoom-custom');
  const syncControls = () => {
    const { mode, customPct } = getPageDisplayPref();
    if (sel) sel.value = mode;
    if (customInput) {
      customInput.value = String(customPct);
      customInput.classList.toggle('hidden', mode !== 'custom');
    }
  };
  syncControls();

  sel?.addEventListener('change', async () => {
    const mode = sel.value;
    setPageDisplayPref(mode, customInput?.value);
    syncControls();
    if (state.pdfBytes) await applyDefaultPageDisplay(scrollerEl, renderCurrentPage, fitPageWidth, fitWholePage);
  });

  customInput?.addEventListener('change', async () => {
    setPageDisplayPref('custom', customInput.value);
    syncControls();
    if (state.pdfBytes) await applyDefaultPageDisplay(scrollerEl, renderCurrentPage, fitPageWidth, fitWholePage);
  });

  bindSpacebarPan(scrollerEl);
}

function isEditableTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function bindSpacebarPan(scrollerEl) {
  const setPan = (active) => {
    state._spacePanActive = active;
    if (scrollerEl) scrollerEl.classList.toggle('space-pan', active);
  };

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || isEditableTarget(e.target) || !state.pdfBytes) return;
    e.preventDefault();
    if (!state._spacePanActive) setPan(true);
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && state._spacePanActive) setPan(false);
  });

  window.addEventListener('blur', () => {
    if (state._spacePanActive) setPan(false);
  });
}
