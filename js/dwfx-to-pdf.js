/**
 * Direct DWFx (.dwfx / OpenXPS) -> Native PDF converter via JSZip + pdf-lib.
 * Parses FixedDocumentSequence -> FixedDocument -> FixedPage XML (<Path>, <Glyphs>,
 * and embedded PNG/JPEG sheet textures) into vector PDF pages at 72/96 pt scale.
 */

const XPS_TO_PT = 72 / 96; // XPS coordinates are 96 DPI; PDF points are 72 DPI

function normalizeZipPath(baseDir, ref) {
  const clean = String(ref || '').replace(/\\/g, '/').trim();
  if (!clean) return '';
  if (clean.startsWith('/')) return clean.slice(1);
  return baseDir ? `${baseDir}/${clean}`.replace(/\/+/g, '/') : clean;
}

function parseColorAttr(raw, rgbFn) {
  if (!raw || raw === 'Transparent') return null;
  const hex = raw.trim().match(/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
  if (!hex) return null;
  const h = hex[1].length === 8 ? hex[1].slice(2) : hex[1];
  const a = hex[1].length === 8 ? parseInt(hex[1].slice(0, 2), 16) / 255 : 1;
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return { color: rgbFn(r, g, b), opacity: a };
}

function parseMatrixAttr(raw) {
  if (!raw) return [1, 0, 0, 1, 0, 0];
  const nums = raw.split(/[,\s]+/).map(Number);
  return nums.length === 6 && nums.every(Number.isFinite) ? nums : [1, 0, 0, 1, 0, 0];
}

function mulMat(a, b) {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function findZipEntry(zip, path) {
  const low = path.toLowerCase();
  const exact = zip.file(path);
  if (exact) return exact;
  for (const name of Object.keys(zip.files)) {
    if (name.toLowerCase() === low && !zip.files[name].dir) return zip.files[name];
  }
  return null;
}

async function resolveFixedPages(zip) {
  const parser = new DOMParser();
  const allNames = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const fpages = [];

  const fdseqName = allNames.find((n) => n.toLowerCase().endsWith('.fdseq'));
  if (fdseqName) {
    const fdseqXml = parser.parseFromString(await zip.file(fdseqName).async('string'), 'application/xml');
    const docRefs = [...fdseqXml.querySelectorAll('DocumentReference')].map((el) => el.getAttribute('Source')).filter(Boolean);
    for (const dRef of docRefs) {
      const fdocPath = normalizeZipPath(fdseqName.split('/').slice(0, -1).join('/'), dRef);
      const fdocEntry = findZipEntry(zip, fdocPath);
      if (!fdocEntry) continue;
      const fdocXml = parser.parseFromString(await fdocEntry.async('string'), 'application/xml');
      const fdocDir = fdocPath.split('/').slice(0, -1).join('/');
      for (const pc of fdocXml.querySelectorAll('PageContent')) {
        const src = pc.getAttribute('Source');
        if (src) fpages.push(normalizeZipPath(fdocDir, src));
      }
    }
  }
  if (!fpages.length) {
    return allNames.filter((n) => n.toLowerCase().endsWith('.fpage')).sort();
  }
  return fpages;
}

export async function dwfxBytesToPdfBytes(dwfxBuffer, PDFLibRef, onStatus = () => {}) {
  const JSZipRef = window.JSZip;
  if (!JSZipRef) throw new Error('JSZip library not loaded.');
  const { PDFDocument, StandardFonts, rgb } = PDFLibRef;

  onStatus('Unpacking DWFx drawing package...');
  const zip = await JSZipRef.loadAsync(dwfxBuffer);
  const fpagePaths = await resolveFixedPages(zip);
  const parser = new DOMParser();

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  if (!fpagePaths.length) {
    const imgNames = Object.keys(zip.files).filter((n) => /\.(png|jpe?g)$/i.test(n) && !zip.files[n].dir);
    if (!imgNames.length) throw new Error('No FixedPage (.fpage) or drawing sheets found inside DWFx archive.');
    for (const imgName of imgNames) {
      const bytes = await zip.file(imgName).async('uint8array');
      const img = /\.png$/i.test(imgName) ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
      const page = pdfDoc.addPage([img.width, img.height]);
      page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    }
    return { pdfBytes: await pdfDoc.save(), pageCount: imgNames.length };
  }

  for (let i = 0; i < fpagePaths.length; i++) {
    const entry = findZipEntry(zip, fpagePaths[i]);
    if (!entry) continue;
    onStatus(`Converting DWFx sheet ${i + 1} / ${fpagePaths.length}...`);
    const xml = parser.parseFromString(await entry.async('string'), 'application/xml');
    const root = xml.querySelector('FixedPage');
    const rawW = Number(root?.getAttribute('Width')) || 1056;
    const rawH = Number(root?.getAttribute('Height')) || 816;
    const pageW = Math.max(72, rawW * XPS_TO_PT);
    const pageH = Math.max(72, rawH * XPS_TO_PT);
    const page = pdfDoc.addPage([pageW, pageH]);

    const walk = async (node, mat) => {
      for (const child of node.children) {
        const tag = child.localName;
        const localMat = parseMatrixAttr(child.getAttribute('RenderTransform'));
        const curMat = mulMat(mat, localMat);
        if (tag === 'Canvas') {
          await walk(child, curMat);
        } else if (tag === 'Path') {
          const data = child.getAttribute('Data') || child.querySelector('Path\\.Data PathGeometry')?.getAttribute('Figures');
          if (!data) continue;
          const strokeCol = parseColorAttr(child.getAttribute('Stroke'), rgb);
          const fillCol = parseColorAttr(child.getAttribute('Fill'), rgb);
          const sw = Math.max(0.25, (Number(child.getAttribute('StrokeThickness')) || 1) * XPS_TO_PT * Math.hypot(curMat[0], curMat[1]));
          const tx = curMat[4] * XPS_TO_PT;
          const ty = pageH - curMat[5] * XPS_TO_PT;
          try {
            page.drawSvgPath(data, {
              x: tx,
              y: ty,
              scale: XPS_TO_PT * Math.hypot(curMat[0], curMat[1]),
              borderColor: strokeCol?.color,
              borderWidth: strokeCol ? sw : 0,
              borderOpacity: strokeCol?.opacity,
              color: fillCol?.color,
              opacity: fillCol?.opacity,
            });
          } catch { /* skip malformed path segment */ }
        } else if (tag === 'Glyphs') {
          const txt = child.getAttribute('UnicodeString');
          if (!txt) continue;
          const ox = (Number(child.getAttribute('OriginX')) || 0) * curMat[0] + curMat[4];
          const oy = (Number(child.getAttribute('OriginY')) || 0) * curMat[3] + curMat[5];
          const em = (Number(child.getAttribute('FontRenderingEmSize')) || 12) * XPS_TO_PT * Math.hypot(curMat[0], curMat[1]);
          const fillCol = parseColorAttr(child.getAttribute('Fill'), rgb);
          try {
            page.drawText(txt, {
              x: ox * XPS_TO_PT,
              y: pageH - oy * XPS_TO_PT,
              size: Math.max(3, Math.min(72, em)),
              font,
              color: fillCol?.color || rgb(0.1, 0.1, 0.12),
            });
          } catch { /* skip unencodable glyph */ }
        }
      }
    };

    if (root) await walk(root, [1, 0, 0, 1, 0, 0]);
  }

  return { pdfBytes: await pdfDoc.save(), pageCount: pdfDoc.getPageCount() };
}
