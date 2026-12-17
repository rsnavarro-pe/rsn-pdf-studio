// Web Worker for running pdf2dwg WebAssembly engine off the main thread.

import init, {
  inspect_file,
  extract_rasters_for_ocr,
  convert_with_ocr,
} from "../pkg/pdf2dwg.js";

let ready = false;

self.onmessage = async (event) => {
  const { id, type, payload } = event.data;
  try {
    if (type === "init") {
      if (!ready) {
        await init();
        ready = true;
      }
      self.postMessage({ id, ok: true, result: { ready: true } });
      return;
    }
    if (!ready) {
      await init();
      ready = true;
    }
    if (type === "inspect") {
      const json = inspect_file(payload.filename, payload.bytes, payload.password ?? null);
      self.postMessage({ id, ok: true, result: JSON.parse(json) });
    } else if (type === "extract_rasters") {
      const json = extract_rasters_for_ocr(payload.filename, payload.bytes, payload.optionsJson);
      self.postMessage({ id, ok: true, result: JSON.parse(json) });
    } else if (type === "convert") {
      const json = convert_with_ocr(
        payload.filename,
        payload.bytes,
        payload.optionsJson,
        payload.ocrResultsJson,
        payload.ocrLabel
      );
      self.postMessage({ id, ok: true, result: JSON.parse(json) });
    } else {
      throw new Error(`Unknown worker action: ${type}`);
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message ? err.message : err) });
  }
};
