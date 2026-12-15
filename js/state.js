/**
 * Central application state (Single Source of Truth).
 */
export const state = {
  pdfBytes: null,
  pdfName: '',
  numPages: 0,
  currentPage: 1,
  zoom: 1.0,
  rotation: 0, // 0, 90, 180, 270
  pageWidthPt: 0,
  pageHeightPt: 0,

  activeTool: 'select', // select | pan | calibrate | distance | perimeter | area | count | cloud | callout | arrow | rect | text | stamp
  selectedId: null,
  selectedIds: [],
  copiedStyle: null,
  stylePaintActive: false,
  addingLeaderToId: null,
  osnap: true,
  snapModes: {
    endpoint: true,
    midpoint: true,
    vertex: true,
    startpoint: true,
    center: true,
  },
  snapPoints: [],
  clipboardMarkup: null,
  activeSymbol: null, // { id, label, category, color, shape, code }
  symbolScale: 1,
  customSymbols: [],

  // Style defaults
  strokeColor: '#c0392b',
  fillColor: '#ffffff',
  fillOpacity: 0.12,
  highlightColor: '#facc15',
  lineWidth: 2,
  lineStyle: 'solid', // solid | dashed | dotted
  fontFamily: 'Helvetica', // Helvetica | Courier | Times
  fontSize: 13,
  fontBold: true,
  fontItalic: false,
  textOpacity: 1.0,
  blendMode: 'normal',
  arrowHead: 'closed', // closed | open | slash | dot | both
  arrowSize: 11,
  cloudArc: 14,
  stampType: 'RSN APPROVED',
  signatureDataUrl: null,

  // Scale calibration: unitsPerPt (displayUnit per PDF point at zoom=1)
  unit: 'm',
  unitsPerPt: null, // null = uncalibrated (shows px/pt)
  scaleLabel: 'Not Set',

  // Annotations & Measurements: { id, page, type, points:[{x,y}], text?, stamp?, color, lineWidth }
  // Coordinates are stored in unrotated PDF points (72 dpi) so they stay accurate across zoom/rotation!
  markups: [],
  undoStack: [],
  redoStack: [],

  // Revision Comparison
  compare: {
    active: false,
    mode: 'overlay', // overlay | side-by-side
    palette: 'red-cyan', // red-cyan | red-green | teal-overlay
    revBBytes: null,
    revBName: '',
    opacity: 0.85,
    diffMetrics: null,
  },

  // Page Layout & Split View (Single/Two-Page Spread & No Split/Vertical/Horizontal Split)
  layout: {
    pageMode: 'single', // 'single' | 'two-page'
    firstPageAlone: true,
    splitMode: 'none', // 'none' | 'vertical' | 'horizontal'
    syncScrollZoom: true,
    splitPage: 1,
    drawBarOpen: false,
  },
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  for (const fn of listeners) fn(state);
}

export function setTool(tool) {
  state.activeTool = tool;
  state.addingLeaderToId = null;
  state.stylePaintActive = false;
  if (tool !== 'select') { state.selectedId = null; state.selectedIds = []; }
  notify();
}

export function pushHistory() {
  state.undoStack.push(JSON.stringify(state.markups));
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack = [];
}

export function addMarkup(markup) {
  pushHistory();
  state.markups.push(markup);
  state.selectedId = markup.id;
  state.selectedIds = [markup.id];
  notify();
}

export function deleteSelectedMarkup() {
  const ids = state.selectedIds?.length ? state.selectedIds : (state.selectedId ? [state.selectedId] : []);
  if (!ids.length) return;
  const delSet = new Set(ids);
  const deletable = state.markups.filter((m) => delSet.has(m.id) && !m.locked);
  if (!deletable.length) return;
  pushHistory();
  const remSet = new Set(deletable.map((m) => m.id));
  state.markups = state.markups.filter((m) => !remSet.has(m.id));
  state.selectedIds = ids.filter((id) => !remSet.has(id));
  state.selectedId = state.selectedIds[0] || null;
  notify();
}

export function undo() {
  if (!state.undoStack.length) return;
  state.redoStack.push(JSON.stringify(state.markups));
  state.markups = JSON.parse(state.undoStack.pop());
  state.selectedId = null;
  state.selectedIds = [];
  notify();
}

export function redo() {
  if (!state.redoStack.length) return;
  state.undoStack.push(JSON.stringify(state.markups));
  state.markups = JSON.parse(state.redoStack.pop());
  state.selectedId = null;
  state.selectedIds = [];
  notify();
}

export const hooks = { beforeLoad: null };

export function clearDocumentState(bytes, name, numPages) {
  if (!state._reloading) hooks.beforeLoad?.();
  state.loadSeq = (state.loadSeq || 0) + 1;
  state.pdfBytes = bytes;
  state.pdfName = name;
  state.numPages = numPages;
  state.currentPage = 1;
  state.rotation = 0;
  state.markups = [];
  state.undoStack = [];
  state.redoStack = [];
  state.selectedId = null;
  state.selectedIds = [];
  notify();
}

export function setPresetScale(preset) {
  // PDF point = 1/72 inch. 1 inch = 0.0254 m
  const PT_TO_M = 0.0254 / 72;
  const PT_TO_FT = 1 / (72 * 12);
  const unitFactors = { m: 1, cm: 100, mm: 1000, ft: 3.280839895, in: 39.37007874 };

  if (!preset) {
    state.unitsPerPt = null;
    state.scaleLabel = 'Not Set';
    notify();
    return;
  }

  if (preset.startsWith('1:')) {
    const ratio = Number(preset.split(':')[1]);
    const metersPerPt = PT_TO_M * ratio;
    state.unitsPerPt = metersPerPt * unitFactors[state.unit];
    state.scaleLabel = preset;
  } else if (preset === '1/4in=1ft') {
    // 0.25 in on paper = 1 ft real -> 18 pt = 1 ft
    const ftPerPt = 1 / (0.25 * 72);
    state.unitsPerPt = ftPerPt * (state.unit === 'ft' ? 1 : state.unit === 'in' ? 12 : 0.3048 * unitFactors[state.unit]);
    state.scaleLabel = '1/4"=1\'';
  } else if (preset === '1/8in=1ft') {
    const ftPerPt = 1 / (0.125 * 72);
    state.unitsPerPt = ftPerPt * (state.unit === 'ft' ? 1 : state.unit === 'in' ? 12 : 0.3048 * unitFactors[state.unit]);
    state.scaleLabel = '1/8"=1\'';
  } else {
    void PT_TO_FT;
  }
  notify();
}

export function convertUnit(oldUnit, newUnit) {
  if (!state.unitsPerPt || oldUnit === newUnit) {
    state.unit = newUnit;
    notify();
    return;
  }
  const toMeters = { m: 1, cm: 0.01, mm: 0.001, ft: 0.3048, in: 0.0254 };
  const factor = toMeters[oldUnit] / toMeters[newUnit];
  state.unitsPerPt = state.unitsPerPt * factor;
  state.unit = newUnit;
  notify();
}
