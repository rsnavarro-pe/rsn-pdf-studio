/**
 * Shared markup helpers: 16 PDF blend modes, rich-text callout recovery,
 * and revision cloud attached-note geometry, SVG rendering & PDF export.
 */

export const PDF_BLEND_MODES = [
  { value: 'normal', label: 'Normal', pdfName: 'Normal' },
  { value: 'multiply', label: 'Multiply', pdfName: 'Multiply' },
  { value: 'screen', label: 'Screen', pdfName: 'Screen' },
  { value: 'overlay', label: 'Overlay', pdfName: 'Overlay' },
  { value: 'darken', label: 'Darken', pdfName: 'Darken' },
  { value: 'lighten', label: 'Lighten', pdfName: 'Lighten' },
  { value: 'color-dodge', label: 'Color Dodge', pdfName: 'ColorDodge' },
  { value: 'color-burn', label: 'Color Burn', pdfName: 'ColorBurn' },
  { value: 'hard-light', label: 'Hard Light', pdfName: 'HardLight' },
  { value: 'soft-light', label: 'Soft Light', pdfName: 'SoftLight' },
  { value: 'difference', label: 'Difference', pdfName: 'Difference' },
  { value: 'exclusion', label: 'Exclusion', pdfName: 'Exclusion' },
  { value: 'hue', label: 'Hue', pdfName: 'Hue' },
  { value: 'saturation', label: 'Saturation', pdfName: 'Saturation' },
  { value: 'color', label: 'Color', pdfName: 'Color' },
  { value: 'luminosity', label: 'Luminosity', pdfName: 'Luminosity' },
];

/**
 * Recover plain lines from imported callouts stored as XML/HTML rich text.
 */
export function recoverCalloutText(raw, fallback = 'CALLOUT') {
  let txt = String(raw ?? '').trim();
  if (!txt) return [fallback];
  if (/<[a-z][^>]*>/i.test(txt)) {
    txt = txt
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  }
  const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines : [fallback];
}

/**
 * Find the closest point on the perimeter of rectangle [p0, p1] to target.
 */
export function closestRectPerimeterPoint(p0, p1, target) {
  const minX = Math.min(p0.x, p1.x);
  const maxX = Math.max(p0.x, p1.x);
  const minY = Math.min(p0.y, p1.y);
  const maxY = Math.max(p0.y, p1.y);
  const cx = Math.max(minX, Math.min(maxX, target.x));
  const cy = Math.max(minY, Math.min(maxY, target.y));

  if (target.x >= minX && target.x <= maxX && target.y >= minY && target.y <= maxY) {
    const dists = [
      { x: minX, y: cy, d: Math.abs(target.x - minX) },
      { x: maxX, y: cy, d: Math.abs(maxX - target.x) },
      { x: cx, y: minY, d: Math.abs(target.y - minY) },
      { x: cx, y: maxY, d: Math.abs(maxY - target.y) },
    ];
    dists.sort((a, b) => a.d - b.d);
    return { x: dists[0].x, y: dists[0].y };
  }
  return { x: cx, y: cy };
}

export function drawCloudAttachedNoteSvg(g, m, pts, stroke, fillCol, sw, fSize, fontFam, fWeight, fStyle, createSvg, drawArrowHeadSvg, arrSize) {
  const raw = (m.text || '').trim();
  const hasAnchor = pts.length >= 3;
  if (!hasAnchor && !raw) return;

  if (!hasAnchor && raw.length <= 5) {
    const tx = Math.min(pts[0].x, pts[1].x) + 14;
    const ty = Math.min(pts[0].y, pts[1].y) - 6;
    g.appendChild(createSvg('polygon', { points: `${tx},${ty - 14} ${tx - 11},${ty + 4} ${tx + 11},${ty + 4}`, fill: '#ffffff', stroke, 'stroke-width': 1.5 }));
    const dt = createSvg('text', { x: tx, y: ty + 2, 'text-anchor': 'middle', fill: stroke, 'font-size': 9.5, 'font-weight': '700' });
    dt.textContent = raw;
    g.appendChild(dt);
    return;
  }

  const noteAnchor = hasAnchor
    ? pts[2]
    : { x: Math.max(pts[0].x, pts[1].x) + 28, y: Math.min(pts[0].y, pts[1].y) - 10 };
  const edgePt = closestRectPerimeterPoint(pts[0], pts[1], noteAnchor);
  const lines = recoverCalloutText(raw, 'Revision Note');
  const maxLen = Math.max(...lines.map((l) => l.length));
  const bw = Math.max(64, maxLen * (fSize * 0.56) + 16);
  const lineH = fSize * 1.24;
  const bh = lines.length * lineH + 10;
  const bx = noteAnchor.x >= edgePt.x ? noteAnchor.x : noteAnchor.x - bw;
  const by = noteAnchor.y - bh / 2;

  g.appendChild(createSvg('line', { x1: noteAnchor.x, y1: noteAnchor.y, x2: edgePt.x, y2: edgePt.y, stroke, 'stroke-width': sw }));
  drawArrowHeadSvg(g, noteAnchor, edgePt, 'dot', Math.max(7, arrSize * 0.8), stroke, sw, createSvg);

  g.appendChild(createSvg('rect', {
    x: bx, y: by, width: bw, height: bh, rx: 3,
    fill: fillCol, 'fill-opacity': '0.96', stroke, 'stroke-width': Math.max(1.2, sw * 0.85),
  }));
  lines.forEach((line, idx) => {
    const t = createSvg('text', {
      x: bx + 8, y: by + 7 + (idx + 0.82) * lineH,
      fill: m.color || '#2C2C2E', 'font-family': fontFam, 'font-size': fSize, 'font-weight': fWeight, 'font-style': fStyle,
    });
    t.textContent = line;
    g.appendChild(t);
  });
}

export function drawCloudAttachedNotePdf(page, m, toPdfY, sw, color, font, rgb, hexToRgb) {
  const raw = (m.text || '').trim();
  const hasAnchor = m.points.length >= 3;
  if (!hasAnchor && !raw) return;
  const [p0, p1] = m.points;

  if (!hasAnchor && raw.length <= 5) {
    page.drawText(`REV ${raw}`, { x: Math.min(p0.x, p1.x) + 4, y: toPdfY(Math.min(p0.y, p1.y)) + 4, size: 9, font, color });
    return;
  }

  const notePt = hasAnchor ? m.points[2] : { x: Math.max(p0.x, p1.x) + 28, y: Math.min(p0.y, p1.y) - 10 };
  const edgePt = closestRectPerimeterPoint(p0, p1, notePt);
  const lines = recoverCalloutText(raw, 'Revision Note');
  const fSize = m.fontSize || 11;
  const maxLen = Math.max(...lines.map((l) => l.length));
  const bw = Math.max(58, maxLen * (fSize * 0.56) + 14);
  const lineH = fSize * 1.24;
  const bh = lines.length * lineH + 8;
  const bx = notePt.x >= edgePt.x ? notePt.x : notePt.x - bw;
  const topPdfY = toPdfY(notePt.y) + bh / 2;

  page.drawLine({ start: { x: notePt.x, y: toPdfY(notePt.y) }, end: { x: edgePt.x, y: toPdfY(edgePt.y) }, thickness: sw, color });
  page.drawCircle({ x: edgePt.x, y: toPdfY(edgePt.y), size: 3, color });
  page.drawRectangle({
    x: bx, y: topPdfY - bh, width: bw, height: bh,
    color: hexToRgb(m.fillColor || '#ffffff', rgb), borderColor: color, borderWidth: Math.max(1, sw * 0.8),
  });
  lines.forEach((line, idx) => {
    page.drawText(line, { x: bx + 6, y: topPdfY - 6 - (idx + 0.8) * lineH, size: fSize, font, color });
  });
}

let gsCounter = 0;

/**
 * Wrap a pdf-lib page draw callback in a PDF ExtGState blend mode when non-normal.
 */
export function withPdfBlendMode(doc, page, blendMode, drawFn, PDFLibRef) {
  const mode = PDF_BLEND_MODES.find((b) => b.value === blendMode);
  if (!mode || mode.value === 'normal') {
    drawFn();
    return;
  }
  const { PDFName, pushGraphicsState, popGraphicsState, setGraphicsState } = PDFLibRef || {};
  if (!PDFName || !pushGraphicsState || !popGraphicsState || !setGraphicsState || !doc?.context || !page?.node?.setExtGState) {
    drawFn();
    return;
  }
  try {
    const gsTag = `RSN_BM_${++gsCounter}`;
    const gsDict = doc.context.obj({ Type: 'ExtGState', BM: PDFName.of(mode.pdfName) });
    const gsRef = doc.context.register(gsDict);
    page.node.setExtGState(PDFName.of(gsTag), gsRef);
    page.pushOperators(pushGraphicsState(), setGraphicsState(gsTag));
    drawFn();
    page.pushOperators(popGraphicsState());
  } catch (_) {
    drawFn();
  }
}
