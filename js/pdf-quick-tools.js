/**
 * Quick PDF Tools: Interactive Form Filler, Page Duplicate/Extract, Reading-Order Copy Text
 */
import { state } from './state.js';
import { getPdfDocA, loadPdfA, renderCurrentPage, renderAllThumbnails } from './pdf-engine.js';
import { triggerDownload } from './pdf-tools-org.js';

const hint = (msg) => { const el = document.getElementById('tool-hint'); if (el) el.textContent = msg; };

export async function copyCurrentPageText() {
  const doc = getPdfDocA();
  if (!doc) return;
  const page = await doc.getPage(state.currentPage);
  const tc = await page.getTextContent();
  const text = tc.items.map((it) => it.str + (it.hasEOL ? '\n' : ' ')).join('').replace(/ +\n/g, '\n').trim();
  if (!text) { hint(`No selectable text found on page ${state.currentPage}.`); return; }
  await navigator.clipboard.writeText(text);
  hint(`Copied ${text.length} characters from page ${state.currentPage} to clipboard.`);
}

export async function duplicateCurrentPage() {
  if (!state.pdfBytes) return;
  const { PDFDocument } = window.PDFLib;
  const doc = await PDFDocument.load(state.pdfBytes.slice().buffer);
  const idx = Math.max(0, state.currentPage - 1);
  const [copy] = await doc.copyPages(doc, [idx]);
  doc.insertPage(idx + 1, copy);
  const out = await doc.save();
  await loadPdfA(out.buffer, state.pdfName);
  hint(`Duplicated page ${state.currentPage} (now ${state.numPages} pages).`);
}

export async function extractPagesPrompt() {
  if (!state.pdfBytes) return;
  const raw = window.prompt(`Extract pages (1–${state.numPages}, e.g. 1, 3-5):`, String(state.currentPage));
  if (!raw) return;
  const indices = [];
  raw.split(',').forEach((part) => {
    const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return;
    const a = Math.max(1, Number(m[1])), b = Math.min(state.numPages, Number(m[2] || m[1]));
    for (let p = a; p <= b; p++) indices.push(p - 1);
  });
  if (!indices.length) { hint('No valid page numbers entered.'); return; }
  const { PDFDocument } = window.PDFLib;
  const src = await PDFDocument.load(state.pdfBytes.slice().buffer);
  const outDoc = await PDFDocument.create();
  (await outDoc.copyPages(src, indices)).forEach((p) => outDoc.addPage(p));
  const out = await outDoc.save();
  const base = (state.pdfName || 'document').replace(/\.pdf$/i, '');
  const outName = `${base}_extracted.pdf`;
  await loadPdfA(out.buffer, outName);
  triggerDownload(new Blob([out], { type: 'application/pdf' }), outName);
  hint(`Extracted ${indices.length} page(s) into ${outName}.`);
}

export async function openFormFillerModal() {
  if (!state.pdfBytes) return;
  const { PDFDocument } = window.PDFLib;
  const doc = await PDFDocument.load(state.pdfBytes.slice().buffer);
  const form = doc.getForm();
  const fields = form.getFields();
  if (!fields.length) { hint('This PDF has no interactive AcroForm fields.'); return; }

  document.getElementById('dm-form-overlay')?.remove();
  const ov = document.createElement('div');
  ov.id = 'dm-form-overlay';
  ov.className = 'dm-overlay';
  ov.innerHTML = `<div class="dm-card" role="dialog" aria-modal="true" aria-label="PDF Form Filler">
    <div style="display:flex;justify-content:space-between;align-items:center">
      <h3>Interactive Form Fields (${fields.length})</h3>
      <div style="display:flex;gap:4px">
        <button type="button" id="dm-fld-prev" class="btn btn-secondary btn-sm">◀ Prev</button>
        <button type="button" id="dm-fld-next" class="btn btn-secondary btn-sm">Next ▶</button>
      </div>
    </div>
    <div id="dm-form-list" class="dm-merge-list" style="max-height:300px"></div>
    <div class="dm-actions">
      <button type="button" id="dm-form-apply" class="btn btn-primary btn-sm">Apply to PDF</button>
      <button type="button" id="dm-form-flatten" class="btn btn-secondary btn-sm">Apply &amp; Flatten</button>
      <button type="button" id="dm-form-close" class="btn btn-secondary btn-sm">Close</button>
    </div>
  </div>`;
  document.body.appendChild(ov);

  const list = ov.querySelector('#dm-form-list');
  const inputs = [];
  fields.forEach((f, idx) => {
    const name = f.getName();
    const row = document.createElement('label');
    row.className = 'dm-field';
    const typeName = f.constructor?.name || '';
    let ctrl;
    if (typeName.includes('CheckBox')) {
      ctrl = document.createElement('input');
      ctrl.type = 'checkbox';
      ctrl.checked = f.isChecked();
    } else if (typeName.includes('Dropdown')) {
      ctrl = document.createElement('select');
      (f.getOptions() || []).forEach((opt) => {
        const o = document.createElement('option');
        o.value = o.textContent = opt;
        ctrl.appendChild(o);
      });
      ctrl.value = f.getSelected()?.[0] || '';
    } else {
      ctrl = document.createElement('input');
      ctrl.type = 'text';
      try { ctrl.value = f.getText() || ''; } catch (_) { ctrl.value = ''; }
    }
    row.textContent = `${idx + 1}. ${name} `;
    row.appendChild(ctrl);
    list.appendChild(row);
    inputs.push({ f, ctrl, typeName });
  });

  let focusIdx = 0;
  const focusField = (i) => {
    focusIdx = (i + inputs.length) % inputs.length;
    inputs[focusIdx]?.ctrl.focus();
  };
  ov.querySelector('#dm-fld-prev').addEventListener('click', () => focusField(focusIdx - 1));
  ov.querySelector('#dm-fld-next').addEventListener('click', () => focusField(focusIdx + 1));
  ov.querySelector('#dm-form-close').addEventListener('click', () => ov.remove());

  const applyForm = async (flatten) => {
    inputs.forEach(({ f, ctrl, typeName }) => {
      try {
        if (typeName.includes('CheckBox')) { if (ctrl.checked) f.check(); else f.uncheck(); }
        else if (typeName.includes('Dropdown')) { if (ctrl.value) f.select(ctrl.value); }
        else { f.setText(ctrl.value); }
      } catch (_) { /* ignore read-only */ }
    });
    if (flatten) form.flatten();
    const out = await doc.save();
    ov.remove();
    await loadPdfA(out.buffer, state.pdfName);
    await renderCurrentPage();
    await renderAllThumbnails();
    hint(flatten ? 'Form fields applied and flattened.' : 'Form fields updated.');
  };

  ov.querySelector('#dm-form-apply').addEventListener('click', () => applyForm(false));
  ov.querySelector('#dm-form-flatten').addEventListener('click', () => applyForm(true));
}

export function initQuickPdfTools() {
  document.getElementById('btn-copy-page-text')?.addEventListener('click', copyCurrentPageText);
  document.getElementById('btn-dup-page')?.addEventListener('click', duplicateCurrentPage);
  document.getElementById('btn-extract-pages')?.addEventListener('click', extractPagesPrompt);
  document.getElementById('btn-form-filler')?.addEventListener('click', openFormFillerModal);
}
