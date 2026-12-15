/**
 * Print Engine: Professional AEC & Technical Drawing Printing to True Scale.
 * Avoids browser print-fit scaling distortions so 1:1, 1/4"=1', and 1:50 drawings print calibrated.
 */
import { state } from './state.js';
import { getPdfDocA } from './pdf-engine.js';
import { buildAnnotatedPdfBytes } from './exporter.js';

const TILE_PAPERS_IN = {
  letter: { w: 8.5, h: 11, label: 'Letter 8.5×11"' },
  tabloid: { w: 11, h: 17, label: 'Tabloid 11×17"' },
  a4: { w: 8.27, h: 11.69, label: 'A4 210×297mm' },
  a3: { w: 11.69, h: 16.54, label: 'A3 297×420mm' },
};

export function initPrintModal() {
  const modal = document.getElementById('print-scale-modal');
  const btnTrigger = document.getElementById('btn-print-scale');
  const btnCancel = document.getElementById('print-scale-cancel');
  const btnConfirm = document.getElementById('print-scale-confirm');
  const tilingSel = document.getElementById('print-scale-tiling');
  const modeSel = document.getElementById('print-scale-mode');
  if (!modal) return;

  if (btnTrigger) btnTrigger.addEventListener('click', openPrintModal);
  if (btnCancel) btnCancel.addEventListener('click', () => modal.classList.add('hidden'));
  tilingSel?.addEventListener('change', updateTilingSummary);
  modeSel?.addEventListener('change', updateTilingSummary);

  if (btnConfirm) {
    btnConfirm.addEventListener('click', async () => {
      const mode = modeSel?.value || 'true-scale';
      const scope = document.getElementById('print-scale-scope')?.value || 'current';
      const quality = document.getElementById('print-scale-quality')?.value || '300';
      const tiling = tilingSel?.value || 'none';
      btnConfirm.disabled = true;
      btnConfirm.textContent = 'Preparing Print Sheets...';
      try {
        await executePrintToScale({ mode, scope, dpi: Number(quality) || 300, tiling });
        modal.classList.add('hidden');
      } catch (err) {
        alert(`Print Preparation Error: ${err?.message || 'Failed'}`);
      } finally {
        btnConfirm.disabled = false;
        btnConfirm.textContent = 'Print Technical Drawing';
      }
    });
  }
}

function getTileSpec(sheetWIn, sheetHIn, tiling) {
  const paper = TILE_PAPERS_IN[tiling];
  if (!paper) return null;
  const overlap = 0.25;
  const land = sheetWIn > sheetHIn;
  const tw = land ? Math.max(paper.w, paper.h) : Math.min(paper.w, paper.h);
  const th = land ? Math.min(paper.w, paper.h) : Math.max(paper.w, paper.h);
  const stepW = Math.max(1, tw - overlap);
  const stepH = Math.max(1, th - overlap);
  const cols = Math.max(1, Math.ceil(Math.max(0.1, sheetWIn - overlap) / stepW));
  const rows = Math.max(1, Math.ceil(Math.max(0.1, sheetHIn - overlap) / stepH));
  return { tw, th, stepW, stepH, cols, rows, label: paper.label };
}

function updateTilingSummary() {
  const infoEl = document.getElementById('print-tiling-info');
  const tiling = document.getElementById('print-scale-tiling')?.value || 'none';
  if (!infoEl) return;
  if (tiling === 'none' || !state.pageWidthPt) {
    infoEl.textContent = 'Prints each PDF page as a single full-size sheet.';
    return;
  }
  const rot90 = state.rotation % 180 === 90;
  const wIn = (rot90 ? state.pageHeightPt : state.pageWidthPt) / 72;
  const hIn = (rot90 ? state.pageWidthPt : state.pageHeightPt) / 72;
  const spec = getTileSpec(wIn, hIn, tiling);
  infoEl.textContent = `Tiles ${wIn.toFixed(1)}"×${hIn.toFixed(1)}" sheet into ${spec.cols}×${spec.rows} = ${spec.cols * spec.rows} ${spec.label} sheets at 1:1 true scale (0.25" overlap).`;
}

export function openPrintModal() {
  const modal = document.getElementById('print-scale-modal');
  if (!modal) return;
  if (!state.pdfBytes) {
    alert('Please load a PDF drawing before opening Print to Scale.');
    return;
  }

  const wIn = (state.pageWidthPt / 72).toFixed(1);
  const hIn = (state.pageHeightPt / 72).toFixed(1);
  const wMm = Math.round(state.pageWidthPt * 0.352778);
  const hMm = Math.round(state.pageHeightPt * 0.352778);

  const docLabel = document.getElementById('print-scale-docname');
  const sizeLabel = document.getElementById('print-scale-sheet-size');
  const scaleLabel = document.getElementById('print-scale-calib');

  if (docLabel) docLabel.textContent = state.pdfName || 'Technical Drawing';
  if (sizeLabel) sizeLabel.textContent = `${wIn}" × ${hIn}" (${wMm} × ${hMm} mm)`;
  if (scaleLabel) scaleLabel.textContent = state.scaleLabel !== 'Not Set' ? state.scaleLabel : 'Uncalibrated (Screen 100%)';
  updateTilingSummary();

  modal.classList.remove('hidden');
}

export async function executePrintToScale({ mode, scope, dpi, tiling = 'none' }) {
  const baseDoc = getPdfDocA();
  if (!baseDoc) throw new Error('No PDF document loaded.');

  let printDoc = baseDoc;
  if (state.markups && state.markups.length > 0) {
    const annBytes = await buildAnnotatedPdfBytes();
    if (annBytes && window.pdfjsLib) {
      printDoc = await window.pdfjsLib.getDocument({ data: new Uint8Array(annBytes) }).promise;
    }
  }

  const pagesToPrint = scope === 'all'
    ? Array.from({ length: printDoc.numPages }, (_, i) => i + 1)
    : [state.currentPage];

  const effDpi = dpi || 300;
  const scale = effDpi / 72;
  const printFrames = [];

  for (const pageNum of pagesToPrint) {
    const page = await printDoc.getPage(pageNum);
    const vp = page.getViewport({ scale, rotation: state.rotation });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;

    const wIn = vp.width / effDpi;
    const hIn = vp.height / effDpi;
    const spec = mode === 'true-scale' ? getTileSpec(wIn, hIn, tiling) : null;

    if (!spec || (spec.cols === 1 && spec.rows === 1)) {
      printFrames.push({ dataUrl: canvas.toDataURL('image/png'), wIn: wIn.toFixed(2), hIn: hIn.toFixed(2) });
    } else {
      const tileWpx = Math.round(spec.tw * effDpi);
      const tileHpx = Math.round(spec.th * effDpi);
      for (let r = 0; r < spec.rows; r++) {
        for (let c = 0; c < spec.cols; c++) {
          const sx = Math.round(c * spec.stepW * effDpi);
          const sy = Math.round(r * spec.stepH * effDpi);
          const sw = Math.min(tileWpx, canvas.width - sx);
          const sh = Math.min(tileHpx, canvas.height - sy);
          if (sw <= 0 || sh <= 0) continue;
          const tileCanvas = document.createElement('canvas');
          tileCanvas.width = tileWpx;
          tileCanvas.height = tileHpx;
          const tctx = tileCanvas.getContext('2d');
          tctx.fillStyle = '#ffffff';
          tctx.fillRect(0, 0, tileWpx, tileHpx);
          tctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
          tctx.fillStyle = 'rgba(44,44,46,0.65)';
          tctx.font = `${Math.max(14, Math.round(effDpi * 0.08))}px sans-serif`;
          tctx.fillText(`P${pageNum} Tile R${r + 1}-C${c + 1} (1:1)`, 18, tileHpx - 16);
          printFrames.push({ dataUrl: tileCanvas.toDataURL('image/png'), wIn: spec.tw.toFixed(2), hIn: spec.th.toFixed(2) });
        }
      }
    }
  }

  openPrintFrame(printFrames, mode);
}

function openPrintFrame(frames, mode) {
  let iframe = document.getElementById('print-engine-frame');
  if (iframe) iframe.remove();

  iframe = document.createElement('iframe');
  iframe.id = 'print-engine-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>RSN PDF Studio — Print to Scale</title>
        <style>
          @page {
            size: ${frames[0]?.wIn}in ${frames[0]?.hIn}in;
            margin: 0;
          }
          html, body {
            margin: 0;
            padding: 0;
            background: #fff;
          }
          .sheet {
            page-break-after: always;
            width: 100%;
            height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            box-sizing: border-box;
          }
          .sheet:last-child {
            page-break-after: avoid;
          }
          img {
            max-width: 100%;
            max-height: 100%;
            object-fit: ${mode === 'fit' ? 'contain' : 'fill'};
            display: block;
          }
        </style>
      </head>
      <body>
        ${frames.map((f) => `<div class="sheet"><img src="${f.dataUrl}" alt="Print Sheet" /></div>`).join('')}
      </body>
    </html>
  `);
  doc.close();

  iframe.contentWindow.focus();
  setTimeout(() => {
    iframe.contentWindow.print();
  }, 400);
}
