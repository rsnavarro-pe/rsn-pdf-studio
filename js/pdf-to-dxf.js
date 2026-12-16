/**
 * Native PDF Vector & Text -> ASCII DXF (AutoCAD R2000/AC1015 compatible) exporter.
 * Supports color/lineweight preservation, scanned-PDF raster fallback, multi-page grid assembly,
 * and analytic ARC/CIRCLE reconstruction (PDF-native curves are flattened to Bezier segments by
 * CAD/PDF generators, so each segment is tested against the known circular-arc Bezier construction
 * and emitted as a true DXF ARC/CIRCLE instead of a polyline approximation when it fits).
 */
import { triggerDownload } from './pdf-tools-org.js';
import { extractRasterDxfEntities } from './dxf-raster.js';

export async function exportPdfToDxf(arrayBuffer, baseName, scope, currentPage, unitsPerPt, unit, onStatus = () => {}) {
  const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer).slice() }).promise;
  const cleanName = baseName.replace(/\.pdf$/i, '');
  const scale = unitsPerPt || 1;
  const insunits = dxfInsUnits(unit, !!unitsPerPt);
  const ocgNames = await getOcgLayerNames(doc);

  if (scope === 'single') {
    onStatus(`Extracting DXF geometry from page ${currentPage}...`);
    const page = await doc.getPage(currentPage);
    const dxf = await pdfPageToDxf(page, window.pdfjsLib.OPS, scale, onStatus, insunits, ocgNames);
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), `${cleanName}_page_${currentPage}.dxf`);
    onStatus(`Exported page ${currentPage} to ${cleanName}_page_${currentPage}.dxf.`);
    return;
  }

  if (scope === 'grid') {
    const dxf = await exportPagesGridDxf(doc, window.pdfjsLib.OPS, scale, onStatus, insunits, ocgNames);
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), `${cleanName}_grid.dxf`);
    onStatus(`Exported ${doc.numPages} pages as a single DXF grid (${cleanName}_grid.dxf).`);
    return;
  }

  const zip = new window.JSZip();
  for (let p = 1; p <= doc.numPages; p++) {
    onStatus(`Extracting DXF for sheet ${p} / ${doc.numPages}...`);
    const page = await doc.getPage(p);
    const dxf = await pdfPageToDxf(page, window.pdfjsLib.OPS, scale, onStatus, insunits, ocgNames);
    zip.file(`${cleanName}_sheet_${String(p).padStart(2, '0')}.dxf`, dxf);
  }
  triggerDownload(await zip.generateAsync({ type: 'blob' }), `${cleanName}_dxf_set.zip`);
  onStatus(`Exported ${doc.numPages} DXF sheets to ${cleanName}_dxf_set.zip.`);
}

async function exportPagesGridDxf(doc, OPS, scale, onStatus, insunits = 0, ocgNames = null) {
  const cols = Math.ceil(Math.sqrt(doc.numPages));
  const gap = 36 * scale;
  const allLines = [], allPolys = [], allTexts = [], allArcs = [];
  let maxExtW = 0, maxExtH = 0;

  let curX = 0, curY = 0, rowMaxH = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    onStatus(`Assembling grid sheet ${p} / ${doc.numPages}...`);
    const page = await doc.getPage(p);
    const ext = await extractPageDxfData(page, OPS, scale, onStatus, ocgNames);

    ext.lines.forEach((l) => allLines.push({ ...l, a: { x: l.a.x + curX, y: l.a.y - curY }, b: { x: l.b.x + curX, y: l.b.y - curY } }));
    ext.polylines.forEach((pl) => allPolys.push({ ...pl, pts: pl.pts.map((pt) => ({ x: pt.x + curX, y: pt.y - curY })) }));
    ext.texts.forEach((t) => allTexts.push({ ...t, x: t.x + curX, y: t.y - curY }));
    ext.arcs.forEach((a) => allArcs.push({ ...a, center: { x: a.center.x + curX, y: a.center.y - curY } }));

    maxExtW = Math.max(maxExtW, curX + ext.w);
    maxExtH = Math.max(maxExtH, curY + ext.h);
    rowMaxH = Math.max(rowMaxH, ext.h);

    if (p % cols === 0) { curX = 0; curY += rowMaxH + gap; rowMaxH = 0; }
    else { curX += ext.w + gap; }
  }
  return buildDxfAscii(maxExtW, maxExtH, allLines, allPolys, allTexts, allArcs, insunits);
}

export async function pdfPageToDxf(page, OPS, scale = 1, onStatus = () => {}, insunits = 0, ocgNames = null) {
  const data = await extractPageDxfData(page, OPS, scale, onStatus, ocgNames);
  return buildDxfAscii(data.w, data.h, data.lines, data.polylines, data.texts, data.arcs, insunits);
}

// Maps the DXF $INSUNITS header variable (AutoCAD's unit-code enum) from this app's display-unit
// string. Uncalibrated drawings have no real-world unit (geometry is raw PDF points), so they are
// correctly unitless (0) rather than defaulting to meters or another unit that isn't actually true.
function dxfInsUnits(unit, calibrated) {
  if (!calibrated) return 0; // 0 = Unitless
  const map = { in: 1, ft: 2, mm: 4, cm: 5, m: 6 };
  return map[unit] ?? 0;
}

// Best-effort PDF Optional Content Group (the PDF spec's native "layers") name lookup, id -> DXF-safe
// layer name. Not all PDF producers populate this, and marked-content attribution inside a page's
// operator list is itself best-effort (see extractPageDxfData) -- when it isn't available, entities
// keep falling back to the existing fixed layer names (PDF_VECTORS, PDF_TEXT, etc.) unchanged.
async function getOcgLayerNames(doc) {
  try {
    const config = await doc.getOptionalContentConfig();
    const groups = config?.getGroups?.();
    if (!groups) return null;
    const map = new Map();
    for (const id of Object.keys(groups)) {
      const name = groups[id]?.name;
      if (name) map.set(id, sanitizeDxfLayerName(name));
    }
    return map.size ? map : null;
  } catch {
    return null; // no optional content, or this pdf.js build/document doesn't support it -- degrade quietly
  }
}

function sanitizeDxfLayerName(name) {
  // DXF layer names may not contain <>/\":;?*|,=` or control characters.
  const cleaned = String(name).replace(/[<>/\\":;?*|,=`\x00-\x1f]/g, '_').trim();
  return (cleaned || 'PDF_LAYER').slice(0, 64);
}

async function extractPageDxfData(page, OPS, scale, onStatus, ocgNames = null) {
  const vp = page.getViewport({ scale: 1 });
  const opList = await page.getOperatorList();
  const textContent = await page.getTextContent();

  const lines = [], polylines = [], texts = [], rawArcs = [];
  // Marked-content (BDC/EMC) layer-name stack, independent of the q/Q graphics-state stack below.
  // Best-effort: only a plain OCG reference (not an OCMD with a visibility expression) resolves to
  // a name; anything else leaves curLayer() falling back to the caller's default layer.
  const mcStack = [];
  const curLayer = () => {
    for (let i = mcStack.length - 1; i >= 0; i--) if (mcStack[i]) return mcStack[i];
    return null;
  };
  let gs = { ctm: [1, 0, 0, 1, 0, 0], aci: 7, lw: 25 };
  const stack = [];
  let subpaths = [], curSub = [];

  const pushPt = (x, y) => {
    const p = applyMatrix(gs.ctm, x, y);
    curSub.push({ x: p.x * scale, y: p.y * scale });
  };
  const finishSub = (close = false) => {
    if (curSub.length >= 2) subpaths.push({ pts: curSub, closed: close, aci: gs.aci, lw: gs.lw, layer: curLayer() });
    curSub = [];
  };
  const commitPath = (closeAll = false) => {
    finishSub(closeAll);
    for (const sp of subpaths) {
      if (sp.pts.length === 2 && !sp.closed) lines.push({ a: sp.pts[0], b: sp.pts[1], aci: sp.aci, lw: sp.lw, layer: sp.layer });
      else if (sp.pts.length >= 2) polylines.push(sp);
    }
    subpaths = [];
  };

  const handleConstructPath = (ops, args) => {
    let idx = 0;
    for (const subOp of ops) {
      if (subOp === OPS.moveTo) { finishSub(false); pushPt(args[idx++], args[idx++]); }
      else if (subOp === OPS.lineTo) { pushPt(args[idx++], args[idx++]); }
      else if (subOp === OPS.curveTo || subOp === OPS.curveTo2 || subOp === OPS.curveTo3) {
        const p0 = curSub[curSub.length - 1] || { x: 0, y: 0 };
        const p1 = subOp === OPS.curveTo2 ? p0 : transformScaled(gs.ctm, args[idx++], args[idx++], scale);
        const p2 = subOp === OPS.curveTo3 ? transformScaled(gs.ctm, args[idx], args[idx + 1], scale) : transformScaled(gs.ctm, args[idx++], args[idx++], scale);
        const p3 = transformScaled(gs.ctm, args[idx++], args[idx++], scale);
        const arcFit = fitArcFromBezier(p0, p1, p2, p3);
        if (arcFit) {
          // This segment is (within tolerance) a true circular arc -- break the straight-segment
          // subpath here, record the arc, and resume the polyline/line chain from the arc's endpoint.
          finishSub(false);
          rawArcs.push({ ...arcFit, aci: gs.aci, lw: gs.lw, layer: curLayer() });
          curSub.push(p3);
        } else {
          sampleCubic(p0, p1, p2, p3, 16).forEach((pt) => curSub.push(pt));
        }
      } else if (subOp === OPS.closePath) { finishSub(true); }
      else if (subOp === OPS.rectangle) {
        finishSub(false);
        const x = args[idx++], y = args[idx++], w = args[idx++], h = args[idx++];
        pushPt(x, y); pushPt(x + w, y); pushPt(x + w, y + h); pushPt(x, y + h);
        finishSub(true);
      }
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i], args = opList.argsArray[i];
    if (fn === OPS.save) stack.push({ ...gs, ctm: [...gs.ctm] });
    else if (fn === OPS.restore) gs = stack.pop() || { ctm: [1, 0, 0, 1, 0, 0], aci: 7, lw: 25 };
    else if (fn === OPS.transform) gs.ctm = mulMatrix(gs.ctm, args);
    else if (fn === OPS.setLineWidth) gs.lw = ptToDxfWeight(args[0]);
    else if (fn === OPS.setStrokeRGBColor) gs.aci = rgbToAci(args[0], args[1], args[2]);
    else if (fn === OPS.setStrokeGray) gs.aci = rgbToAci(args[0] * 255, args[0] * 255, args[0] * 255);
    else if (fn === OPS.constructPath) handleConstructPath(args[0], args[1]);
    else if (fn === OPS.moveTo) { finishSub(false); pushPt(args[0], args[1]); }
    else if (fn === OPS.lineTo) pushPt(args[0], args[1]);
    else if (fn === OPS.rectangle) handleConstructPath([OPS.rectangle], args);
    else if (fn === OPS.closePath) finishSub(true);
    else if ([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(fn)) {
      commitPath(fn === OPS.closeStroke || fn === OPS.closeFillStroke || fn === OPS.closeEOFillStroke);
    } else if (fn === OPS.endPath) { subpaths = []; curSub = []; }
    else if (fn === OPS.beginMarkedContentProps) {
      const [tag, props] = args;
      mcStack.push(tag === 'OC' && props?.type === 'OCG' && ocgNames ? ocgNames.get(props.id) || null : null);
    } else if (fn === OPS.beginMarkedContent) { mcStack.push(null); }
    else if (fn === OPS.endMarkedContent) { mcStack.pop(); }
  }

  for (const item of textContent.items) {
    const str = (item.str || '').trim();
    if (!str) continue;
    const [a, b, , , tx, ty] = item.transform;
    texts.push({ x: tx * scale, y: ty * scale, height: Math.max(1, Math.hypot(a, b) * scale), rot: (Math.atan2(b, a) * 180) / Math.PI, text: str, aci: 7 });
  }

  // Fallback for scanned PDFs with zero native vector paths
  if (!lines.length && !polylines.length && !rawArcs.length) {
    const raster = await extractRasterDxfEntities(page, scale, onStatus);
    lines.push(...raster.lines);
    if (!texts.length) texts.push(...raster.texts);
  }

  const arcs = mergeArcsToCircles(rawArcs);
  return { w: vp.width * scale, h: vp.height * scale, lines, polylines, texts, arcs };
}

const DEFAULT_DXF_LAYERS = ['PDF_VECTORS', 'PDF_TEXT', 'PDF_RASTER_VECTORS', 'PDF_OCR_TEXT'];

function buildDxfAscii(extW, extH, lines, polylines, texts, arcs = [], insunits = 0) {
  // Every entity below resolves its own layer with `|| 'PDF_VECTORS'`/`'PDF_TEXT'`, so collect the
  // same resolved names here (not the raw .layer field, which may be null) to build a matching
  // TABLES/LAYER section -- otherwise entities would reference layers no TABLES entry defines.
  const layerNames = new Set(DEFAULT_DXF_LAYERS);
  lines.forEach((l) => layerNames.add(l.layer || 'PDF_VECTORS'));
  polylines.forEach((p) => layerNames.add(p.layer || 'PDF_VECTORS'));
  texts.forEach((t) => layerNames.add(t.layer || 'PDF_TEXT'));
  arcs.forEach((a) => layerNames.add(a.layer || 'PDF_VECTORS'));

  const out = [
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1015',
    '9', '$INSUNITS', '70', String(insunits),
    '9', '$EXTMIN', '10', '0.0', '20', '0.0', '30', '0.0',
    '9', '$EXTMAX', '10', extW.toFixed(4), '20', extH.toFixed(4), '30', '0.0',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', String(layerNames.size),
  ];
  for (const name of layerNames) {
    out.push('0', 'LAYER', '2', name, '70', '0', '62', '7', '6', 'CONTINUOUS');
  }
  out.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES');

  for (const l of lines) {
    out.push('0', 'LINE', '8', l.layer || 'PDF_VECTORS', '62', String(l.aci ?? 7), '370', String(l.lw ?? 25),
      '10', l.a.x.toFixed(4), '20', l.a.y.toFixed(4), '30', '0.0',
      '11', l.b.x.toFixed(4), '21', l.b.y.toFixed(4), '31', '0.0');
  }
  for (const poly of polylines) {
    out.push('0', 'LWPOLYLINE', '8', poly.layer || 'PDF_VECTORS', '62', String(poly.aci ?? 7), '370', String(poly.lw ?? 25),
      '90', String(poly.pts.length), '70', poly.closed ? '1' : '0');
    poly.pts.forEach((p) => out.push('10', p.x.toFixed(4), '20', p.y.toFixed(4)));
  }
  for (const t of texts) {
    out.push('0', 'TEXT', '8', t.layer || 'PDF_TEXT', '62', String(t.aci ?? 7),
      '10', t.x.toFixed(4), '20', t.y.toFixed(4), '30', '0.0',
      '40', t.height.toFixed(4), '50', t.rot.toFixed(3), '1', t.text.replace(/\r?\n/g, ' '));
  }
  for (const a of arcs) {
    if (a.type === 'CIRCLE') {
      out.push('0', 'CIRCLE', '8', a.layer || 'PDF_VECTORS', '62', String(a.aci ?? 7), '370', String(a.lw ?? 25),
        '10', a.center.x.toFixed(4), '20', a.center.y.toFixed(4), '30', '0.0',
        '40', a.radius.toFixed(4));
    } else {
      out.push('0', 'ARC', '8', a.layer || 'PDF_VECTORS', '62', String(a.aci ?? 7), '370', String(a.lw ?? 25),
        '10', a.center.x.toFixed(4), '20', a.center.y.toFixed(4), '30', '0.0',
        '40', a.radius.toFixed(4),
        '50', ((a.start * 180) / Math.PI).toFixed(3), '51', ((a.end * 180) / Math.PI).toFixed(3));
    }
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n') + '\n';
}

function rgbToAci(r, g, b) {
  const n = (v) => (v <= 1 && (r <= 1 && g <= 1 && b <= 1) ? v * 255 : v);
  const R = n(r), G = n(g), B = n(b);
  if (Math.max(R, G, B) - Math.min(R, G, B) < 30) return R < 80 || R > 210 ? 7 : 8;
  if (R >= G && R >= B) return G > 160 ? 2 : B > 140 ? 6 : 1;
  if (G >= R && G >= B) return B > 160 ? 4 : 3;
  return R > 140 ? 6 : 5;
}

function ptToDxfWeight(pt) {
  const mm100 = (Number(pt) || 0.7) * 35.2778;
  const std = [0, 9, 15, 25, 35, 50, 70, 100];
  return std.reduce((best, cur) => (Math.abs(cur - mm100) < Math.abs(best - mm100) ? cur : best), 25);
}

function mulMatrix(m1, m2) {
  return [m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1], m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3], m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5]];
}
function applyMatrix(m, x, y) { return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }; }
function transformScaled(m, x, y, s) { const p = applyMatrix(m, x, y); return { x: p.x * s, y: p.y * s }; }
function sampleCubic(p0, p1, p2, p3, steps) {
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, mt = 1 - t;
    pts.push({ x: mt ** 3 * p0.x + 3 * mt ** 2 * t * p1.x + 3 * mt * t ** 2 * p2.x + t ** 3 * p3.x, y: mt ** 3 * p0.y + 3 * mt ** 2 * t * p1.y + 3 * mt * t ** 2 * p2.y + t ** 3 * p3.y });
  }
  return pts;
}

function normAngle(a) {
  let x = a % (2 * Math.PI);
  if (x < 0) x += 2 * Math.PI;
  return x;
}

// DXF ARC entities are always swept counter-clockwise from the start angle to the end angle.
// A Bezier segment can run either way, so pick whichever direction (p0->p3 or p3->p0, both CCW)
// actually passes through the curve's own midpoint -- that is the real arc, regardless of winding.
function arcAnglesForDxf(a0, a3, am) {
  const n0 = normAngle(a0), n3 = normAngle(a3), nm = normAngle(am);
  const ccwSweep = normAngle(n3 - n0);
  const midCcw = normAngle(nm - n0);
  return midCcw <= ccwSweep + 1e-6 ? { start: n0, end: n3 } : { start: n3, end: n0 };
}

// Cubic Beziers used by PDF generators (including AutoCAD/Civil3D's PDF export) to draw a circular
// arc have a specific geometric signature: the tangent at each endpoint (p1-p0 and p3-p2) is
// perpendicular to the radius at that point. That lets the circle's center be solved directly from
// the two endpoint tangents, with no sampling -- then verified (not assumed) by checking both
// endpoints and the curve's own midpoint sit on the same circle within tolerance.
function fitArcFromBezier(p0, p1, p2, p3, tolFrac = 0.015) {
  const t0x = p1.x - p0.x, t0y = p1.y - p0.y;
  const t3x = p3.x - p2.x, t3y = p3.y - p2.y;
  const len0 = Math.hypot(t0x, t0y), len3 = Math.hypot(t3x, t3y);
  if (len0 < 1e-6 || len3 < 1e-6) return null; // degenerate control points -- not an arc

  const n0x = -t0y / len0, n0y = t0x / len0;
  const n3x = -t3y / len3, n3y = t3x / len3;
  const denom = n0x * n3y - n0y * n3x;
  if (Math.abs(denom) < 1e-9) return null; // parallel tangents -- straight-ish segment, not a usable arc

  const dx = p3.x - p0.x, dy = p3.y - p0.y;
  const s = (dx * n3y - dy * n3x) / denom;
  const cx = p0.x + s * n0x, cy = p0.y + s * n0y;

  const r0 = Math.hypot(p0.x - cx, p0.y - cy);
  const r3 = Math.hypot(p3.x - cx, p3.y - cy);
  if (r0 < 1e-6 || Math.abs(r0 - r3) / r0 > tolFrac) return null;

  // Midpoint of the actual cubic curve at t=0.5 (Bernstein weights 0.125/0.375/0.375/0.125).
  const midx = 0.125 * p0.x + 0.375 * p1.x + 0.375 * p2.x + 0.125 * p3.x;
  const midy = 0.125 * p0.y + 0.375 * p1.y + 0.375 * p2.y + 0.125 * p3.y;
  const rm = Math.hypot(midx - cx, midy - cy);
  if (Math.abs(rm - r0) / r0 > tolFrac) return null; // rejects S-curves / inflections a 2-point check would miss

  const a0 = Math.atan2(p0.y - cy, p0.x - cx);
  const a3 = Math.atan2(p3.y - cy, p3.x - cx);
  const am = Math.atan2(midy - cy, midx - cx);
  const { start, end } = arcAnglesForDxf(a0, a3, am);
  return { center: { x: cx, y: cy }, radius: (r0 + r3) / 2, start, end };
}

// AutoCAD/Civil3D-style PDF exports typically draw a full circle as four consecutive quarter-arc
// Bezier segments. Chain consecutive same-center/same-radius arcs back into one entity, collapsing
// to a DXF CIRCLE when the combined sweep is (within tolerance) a full 360 degrees.
function mergeArcsToCircles(rawArcs, tolFrac = 0.015) {
  const out = [];
  let i = 0;
  while (i < rawArcs.length) {
    const chain = [rawArcs[i]];
    let j = i + 1;
    while (
      j < rawArcs.length &&
      Math.hypot(rawArcs[j].center.x - chain[0].center.x, rawArcs[j].center.y - chain[0].center.y) < chain[0].radius * tolFrac + 1e-6 &&
      Math.abs(rawArcs[j].radius - chain[0].radius) / chain[0].radius < tolFrac
    ) {
      chain.push(rawArcs[j]);
      j++;
    }
    const first = chain[0], last = chain[chain.length - 1];
    if (chain.length > 1) {
      let sweep = 0;
      for (const a of chain) sweep += normAngle(a.end - a.start);
      if (sweep > 2 * Math.PI - 0.05) {
        out.push({ type: 'CIRCLE', center: first.center, radius: first.radius, aci: first.aci, lw: first.lw, layer: first.layer });
      } else {
        out.push({ type: 'ARC', center: first.center, radius: first.radius, start: first.start, end: last.end, aci: first.aci, lw: first.lw, layer: first.layer });
      }
    } else {
      out.push({ type: 'ARC', ...first });
    }
    i = j;
  }
  return out;
}
