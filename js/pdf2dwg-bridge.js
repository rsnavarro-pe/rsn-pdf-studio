/**
 * Client-side PDF -> Native AutoCAD .DWG / .DXF bridge powered by pdf2dwg WebAssembly
 */
import { triggerDownload } from './pdf-tools-org.js';

let worker = null;
let reqId = 0;
const pending = new Map();

function getWorker() {
  if (!worker) {
    worker = new Worker('js/pdf2dwg-worker.js', { type: 'module' });
    worker.onmessage = (e) => {
      const { id, ok, result, error } = e.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok) p.resolve(result);
      else p.reject(new Error(error || 'pdf2dwg worker error'));
    };
    worker.onerror = (err) => {
      for (const p of pending.values()) p.reject(new Error(err?.message || 'Worker failed'));
      pending.clear();
    };
  }
  return worker;
}

function callWorker(type, payload) {
  return new Promise((resolve, reject) => {
    const id = ++reqId;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, type, payload });
  });
}

export async function exportPdfToNativeDwg(bytes, fileName, pageNum = 1, format = 'dwg', onStatus = () => {}) {
  onStatus(`Initializing pdf2dwg WASM engine...`);
  await callWorker('init', {});
  onStatus(`Converting ${fileName} (page ${pageNum}) to .${format.toUpperCase()}...`);
  const optionsJson = JSON.stringify({
    format,
    pages: String(pageNum),
    scale: 1.0,
    dpi: 200,
  });
  const res = await callWorker('convert', {
    filename: fileName || 'drawing.pdf',
    bytes: new Uint8Array(bytes).slice(),
    optionsJson,
    ocrResultsJson: '[]',
    ocrLabel: 'none',
  });
  const outBytes = new Uint8Array(res.bytes || res.outputBytes || []);
  if (!outBytes.length) throw new Error('pdf2dwg returned empty output');
  const base = (fileName || 'drawing').replace(/\.pdf$/i, '');
  const outName = `${base}_p${pageNum}.${format}`;
  triggerDownload(new Blob([outBytes], { type: 'application/octet-stream' }), outName);
  onStatus(`Exported ${outName} (${(outBytes.length / 1024).toFixed(1)} KB)`);
}
