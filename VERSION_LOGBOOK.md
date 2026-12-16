# RSN PDF Studio — Upstream Sync & Versioning Logbook

This logbook tracks bi-weekly upstream checks against the Open PDF Studio reference repository, along with all integrated features, architectural improvements, and version releases in **RSN PDF Studio**.

---

## Upstream Reference Sources

| Upstream Project | GitHub Repository | Primary Scope / Modules Monitored | Sync Cadence |
| :--- | :--- | :--- | :--- |
| **Open PDF Studio** | `OpenAEC-Foundation/open-pdf-studio` | AEC & Engineering PDF annotations, scale calibration, quantity takeoff (BOQ), multi-leader callouts/arrows, revision clouds, CAD (`.dwg` / `.dxf`) vector conversion, OSNAP vector snapping | Every 2 weeks (1st & 15th) |

---

## Release & Integration History

### `v1.12.0` — 2026-12-15 ($INSUNITS Header Variable & OCG→DXF Layer Mapping) — RSN-original, not from upstream sync
- **Context:** continuation of the `v1.11.0` AutoCAD "Import PDF" gap analysis. Closes two remaining items: exported DXF files had no `$INSUNITS` (so a calibrated real-world scale wasn't recorded for the receiving CAD application), and all entities referenced fixed layer names (`PDF_VECTORS`, `PDF_TEXT`, ...) with no formal `TABLES`/`LAYER` section, and with no attempt to preserve the PDF's own Optional Content Groups (OCGs — the PDF spec's native "layers") as distinct DXF layers.
- **`$INSUNITS` (`js/pdf-to-dxf.js`):**
  - Added `dxfInsUnits(unit, calibrated)`, mapping this app's scale-calibration unit (`m`/`cm`/`mm`/`ft`/`in`) to the correct AutoCAD unit code (6/5/4/2/1). An uncalibrated drawing (geometry still in raw PDF points) now correctly emits `0` (Unitless) rather than guessing a real-world unit.
  - `exportPdfToDxf()`'s public signature gained a `unit` parameter (threaded from `state.unit`); updated all 3 call sites (`js/context-menu.js`, `js/main.js`, `js/tools-ui.js`).
- **DXF `TABLES`/`LAYER` section + OCG layer mapping (`js/pdf-to-dxf.js`):**
  - Added `getOcgLayerNames(doc)` — calls `doc.getOptionalContentConfig()` once per export and builds an `id -> sanitized DXF layer name` map from `config.getGroups()`; returns `null` on any failure (no OCGs, or an older pdf.js build without the API) so the feature degrades to prior behavior.
  - Added a marked-content (`BDC`/`EMC`) tracking stack in `extractPageDxfData()`, independent of the existing `q`/`Q` graphics-state stack, that resolves the nearest enclosing named OCG (plain `{type:"OCG", id}` references only — an OCMD with a visibility expression is not resolved and falls back to the default layer) and tags each line/polyline/arc with it as it's committed.
  - `buildDxfAscii()` now emits a proper `TABLES`/`LAYER` section listing every layer actually referenced (OCG names plus the existing fixed fallback names), so every entity's layer reference (group code 8) now has a matching table definition — previously entities referenced undefined layers regardless of OCG support.
  - **Caveat (flagged as an engineering judgment call, not fully verified in-browser):** OCG name resolution only covers the simple, documented `OptionalContentConfig.getGroup(id).name` path verified against the pinned `pdfjs-dist@3.11.174` source; extracted *text* (`page.getTextContent()`) is a separate pdf.js API that doesn't expose marked-content context, so text entities are not layer-tagged by OCG — they keep the existing `PDF_TEXT` default. Recommend a live test against a real multi-layer PDF (e.g. a Civil 3D or Bluebeam export with named OCGs) before relying on this for layer-critical deliverables.
  - Verified the `$INSUNITS`/`TABLES` wiring itself (unit-code mapping, layer-name sanitization, and that every entity's layer reference has a matching table entry) with a standalone Node harness (18/18 checks passed); the OCG *name resolution* step could not be exercised without a real pdf.js runtime + multi-layer PDF.

### `v1.11.0` — 2026-12-15 (PDF→DXF Analytic Arc/Circle Reconstruction) — RSN-original, not from upstream sync
- **Context:** gap analysis against AutoCAD's native "Import PDF" dialog found that `js/pdf-to-dxf.js` always flattened curves to straight-segment polylines, while the reverse-direction converters (`js/dxf-to-pdf.js`, `js/dwg-to-pdf.js`) already read/render true `ARC`/`CIRCLE` entities — the gap was specifically in the PDF→DXF export path, not the DXF model itself. This entry is an RSN addition independent of the `OpenAEC-Foundation/open-pdf-studio` upstream project; it is not expected to appear in a future upstream sync.
- **Analytic arc/circle fitting (`js/pdf-to-dxf.js`):**
  - Added `fitArcFromBezier()` — solves the circle center from the two endpoint tangents (perpendicular-bisector intersection) and verifies the fit (not merely assumes it) by checking equal radius at both endpoints and at the curve's true t=0.5 midpoint within a 1.5% tolerance, rejecting S-curves/inflections a 2-point check would miss.
  - Added `arcAnglesForDxf()` to resolve correct CCW sweep direction per DXF's `ARC` convention (always swept CCW from start to end angle), using the curve's own midpoint to disambiguate.
  - Added `mergeArcsToCircles()` to chain consecutive same-center/same-radius arcs — how AutoCAD/Civil3D-style PDF export typically draws a full circle, as four quarter-arc Bezier segments — into a single DXF `CIRCLE` when the combined sweep is ~360°, otherwise a combined `ARC`.
  - `handleConstructPath()`'s curve branch now tries the arc fit first and falls back unchanged to the existing `sampleCubic()` polyline flattening on any non-circular or degenerate curve — no behavior change for non-arc geometry.
  - `buildDxfAscii()` now emits true `ARC` (group codes 10/20/30/40/50/51) and `CIRCLE` (10/20/30/40) entities; `exportPagesGridDxf()` translates arc centers correctly for multi-page grid assembly.
  - Verified with a standalone Node harness reproducing the kappa-constant Bezier construction AutoCAD/PDF generators use for circular arcs: single-quadrant arc recovery, 4-quadrant merge to `CIRCLE`, 2-quadrant merge to a 180° `ARC`, and correct rejection of a genuine S-curve and a degenerate/collinear cubic (19/19 checks passed).
- **Not yet addressed (tracked as follow-on work, not part of this entry):** `$INSUNITS` DXF header variable is still unset; PDF Optional Content Groups (PDF-native "layers") are not yet mapped to a DXF `TABLES`/`LAYER` section — entities still reference fixed layer names (`PDF_VECTORS`, `PDF_TEXT`, etc.) with no formal table definitions.

### `v1.10.0` — 2026-12-15 (Style Painter & Persistent Defaults, Multi-Select & Grouping, Arbitrary Rotation & Arc Flip, Open-Circle Arrowheads, Print Page Tiling & DWFx Opening)
- **Style Painter & Persistent Tool Defaults (`js/style-painter.js`, `js/markup-props.js`, `js/context-menu.js`, `index.html`):**
  - Added `Copy Style`, `Paste Style`, and interactive one-click `Paint` (`#btn-paint-style`) carrying over complete visual properties (stroke/fill colors, opacities, line width/style, font family/size/weight/opacity, arrowhead/cloud settings, and all 16 PDF blend modes).
  - Added `Set Default` (`#btn-set-default-style`) persisting active properties including blend mode in `localStorage` (`rsn_pdf_style_defaults_v1`) and restoring them on startup.
- **Multi-Select, Grouping, Z-Order Arrange, Lock, Arbitrary Rotation & Arc Flip (`js/markup-arrange.js`, `js/overlay.js`, `js/overlay-draw.js`, `js/exporter.js`, `js/main.js`):**
  - Added `Shift + Click` multi-selection toggling (including removing already-selected markups from the active selection) and `Ctrl+G` / `Ctrl+Shift+G` grouping & ungrouping.
  - Added `Bring Forward` (`Ctrl+]`), `Send Backward` (`Ctrl+[`), `Lock / Unlock`, arbitrary-angle rotation (`#mod-rot-deg` / `#mod-rot-apply`) across all shapes including polylines and freehand strokes, and `arcSweep` mirroring on `Flip H` / `Flip V` for CAD arcs.
- **Open-Circle Line Endings & Crisp Double-Click Finish (`js/markup-props.js`, `js/exporter.js`, `js/overlay.js`, `index.html`):**
  - Added `Open Circle` (`open-circle`) arrowhead style to `#prop-arrow-head`, live SVG overlay, and `pdf-lib` PDF export.
  - Deduplicated trailing near-identical vertices when finishing `area`, `perimeter`, `cutout`, `polyline`, and `polygon` markups via double-click.
- **Multi-Sheet Print Tiling (`js/print-engine.js`, `#print-scale-modal`):**
  - Added `Page Tiling` (`Letter`, `Tabloid`, `A4`, `A3`) with `0.25"` overlap, live tile grid summary (`#print-tiling-info`), and tile-labeled `1:1` sheet slicing for oversize engineering drawings.
- **Direct DWFx & Multi-File CAD Opening (`js/dwfx-to-pdf.js`, `js/doc-manager.js`, `js/main.js`):**
  - Added client-side `.dwfx` (OpenXPS) package parser converting `<Path>`, `<Glyphs>`, and embedded raster sheets via `JSZip` + `pdf-lib` into native PDF tabs alongside multi-file `.pdf`, `.dwg`, and `.dxf` drop/open support.

### `v1.9.0` — 2026-12-01 (Revision Cloud Attached Notes, All 16 PDF Blend Modes, Rich-Text Callout Recovery, Default Page Display & Spacebar Pan)
- **Revision Cloud Attached Notes & Anchored Leader Lines (`js/markup-helpers.js`, `js/overlay.js`, `js/geometry.js`, `js/exporter.js`):**
  - Added `+ Note` / `Move Note` attachment for Revision Clouds (`#btn-add-leader`), anchoring a leader line and multi-line note box to the nearest perimeter point of the cloud (`closestRectPerimeterPoint`).
  - Dragging the cloud moves the attached note with it, while dragging the note handle repositions the note freely with the leader staying anchored on both the live SVG overlay and exported PDFs.
- **All 16 PDF Blend Modes (`js/markup-helpers.js`, `js/markup-props.js`, `js/overlay-draw.js`, `js/exporter.js`, `#prop-blend-mode`):**
  - Added full support for all 16 standard PDF blend modes (`Normal`, `Multiply`, `Screen`, `Overlay`, `Darken`, `Lighten`, `Color Dodge`, `Color Burn`, `Hard Light`, `Soft Light`, `Difference`, `Exclusion`, `Hue`, `Saturation`, `Color`, `Luminosity`) in the Properties & Style inspector, live SVG `mix-blend-mode`, and `pdf-lib` `ExtGState` (`/BM`) PDF export.
- **Callout Rich-Text Recovery & Multiline Rendering (`js/markup-helpers.js`, `js/overlay-draw.js`, `js/exporter.js`):**
  - Added `recoverCalloutText()` to sanitize XML/HTML rich-text callout strings and render multi-line callout boxes cleanly on canvas and PDF exports.
- **Default Page Display Preferences & Spacebar Momentary Pan (`js/viewport-prefs.js`, `js/pdf-engine.js`, `js/overlay.js`, `#panel-layout`):**
  - Added `DEFAULT ON OPEN` selector (`Fit Width`, `Fit Page`, preset zooms, or `Custom %`) persisted in `localStorage` and applied automatically when opening new PDFs.
  - Added momentary `Spacebar` canvas panning (`grab`/`grabbing` cursor) from any active tool, plus sticky active-thumbnail scroll tracking in the Pages panel (`js/ui.js`).

### `v1.8.0` — 2026-11-15 (Composite Revision Difference Engine, Digital Signature & Integrity Audit, Print to True Scale & BOQ Submittal Reports)
- **Open PDF Studio Composite Revision Difference Engine (`js/compare.js`, `#compare-bar`):**
  - Upgraded revision comparison from simple overlay to full composite difference rendering matching OpenAEC Open PDF Studio standards:
    - Red (`#dc2626`) highlighting for elements removed in Rev B (Rev A only).
    - Cyan (`#0891b2`) or Emerald (`#16a34a`) highlighting for elements added in Rev B (Rev B only).
    - Dark Slate (`#1e293b`) blending for unchanged common drawing geometry.
    - Selectable color palettes (`Red / Cyan Diff (OpenAEC)`, `Red / Green Diff`, and `Teal Rev B Overlay`).
  - Added quantitative difference metrics: live `% Area Difference` badge and modified pixel count (`#compare-diff-pill`).
- **Digital Signature & Document Integrity Audit (`js/signature.js`, `#sig-verify-modal`):**
  - Integrated digital signature validation and structural inspection:
    - Scans for `/Type /Sig`, `/ByteRange`, `/Contents`, `/SubFilter`, Signer CN, Date, Reason, and Location.
    - Computes whole-file SHA-256 integrity hash via native `crypto.subtle`.
    - Detects whether signatures cover 100% of document bytes (`VALID_INTACT`) or if post-signing revisions/bytes were appended (`REVISED_AFTER_SIGNING`).
    - Added one-click JSON Audit Certificate export (`sig-verify-export-cert`).
- **True Scale Technical Drawing Printing (`js/print-engine.js`, `#print-scale-modal`, `Ctrl+P`):**
  - Added dedicated AEC technical drawing printing engine that bypasses browser print margin distortions.
  - Supports 1:1 Actual Size (preserving calibrated engineering scales such as 1/4"=1' or 1:50) and Fit to Page with custom quality options (300 DPI vector plot quality or 150 DPI draft).
  - Bakes vector annotations/markups using `buildAnnotatedPdfBytes()` for full print fidelity.
- **AcroForm Form-Data Extraction & Submittal Takeoff Reports (`js/pdf-tools-extra.js`, `js/takeoff.js`):**
  - Added `exportFormFields()` supporting one-click JSON and CSV export of all AcroForm field values.
  - Added `exportBoqSummaryReport()` generating itemized Markdown submittal takeoff reports with trade breakdown, lineal/area/volume metrics, extended costs, and professional PE/Architect review sign-off blocks.
- **Keyboard Workflow Enhancements (`js/main.js`):**
  - Added `Ctrl+P` / `Cmd+P` shortcut for Print Drawing to True Scale.
  - Added `Ctrl+A` / `Cmd+A` shortcut in Select mode to quickly select/toggle markups on the current sheet.

### `v1.7.0` — 2026-11-14 (Open PDF Studio Drawing Ribbon, Granular OSNAP, Modify/Clipboard & AEC / NEN 1414 Symbol Palette)
- **Upstream Alignment (`https://open-pdf-studio.open-aec.com` v2026.44.8):**
  - **Expanded Drawing Ribbon (`#draw-subtoolbar`):** Structured into `SELECTION` (`Select`, `Hand`, `Region`), `DRAW` (`Line`, `Arrow`, `Polyline`, `Polygon`, `Rect`, `Ellipse`, `Arc`, `Cloud`, `Hatch`, `Star`, `Callout`, `Pen`, `Highlight`, `Eraser`), `SNAP` (`Object snap` master toggle + `Endpoint`, `Midpoint`, `Vertex`, `Start point`, `Center` checkboxes with distinct snap glyphs), `MODIFY` (`Rotate CW`, `Rotate CCW`, `Flip H`, `Flip V`, `Duplicate`), `CLIPBOARD` (`Copy`, `Paste`, `Cut`), and `COLLECTION` (`Palette`, `Save Sym`).
  - **AEC & NEN 1414 Tool Palette (`js/symbol-palette.js`, `⊞ Symbols` Tab):** Added 12 searchable, scalable (`0.5x`–`3x`) symbol libraries (`NL IFC Construction`, `NL Electrical`, `NL Construction Site`, `NL Sanitary`, `NL Kitchen`, and 7 `NL NEN 1414` fire/safety/HVAC/sprinkler libraries) plus custom symbol saving, rendered on both SVG and exported PDFs.
  - **Document & Annotations Inspector + Statistics Pill:** Added live `File`, `Pages`, `Page Size`, `Total Markups`, and `On Page` summary rows in the right Properties panel and a `Statistics` badge in the status bar.

### `v1.6.0` — 2026-11-14 (Draw Sub-Toolbar, Single/Two-Page Spreads & Vertical/Horizontal Split View)
- **New Features Integrated:**
  - **Dedicated Draw Toolbar (`#draw-subtoolbar`, `✏ Draw`):** Added full drawing and shape suite matching Open PDF Studio (`Pen`, `Highlighter`, `Eraser`, `Callout`, `Polyline`, `Polygon`, `Revision Cloud`, `Rectangle`, `Circle/Ellipse`, `Straight Line`, and `Arrow`) with full SVG rendering and native `pdf-lib` export (`js/overlay-draw.js`, `js/overlay.js`, `js/exporter.js`).
  - **Layout Options Panel (`◫ Layout` Tab & Button):**
    - **Page Layout:** Switch between **Single Page** (`📄`) and **Two Page** (`📖`) side-by-side book spread views, plus **Show first page alone** cover-page toggle (`js/layout-view.js`).
    - **Split View:** Switch between **No Split** (`▭`), **Vertical Split** (`◫` side-by-side panes), and **Horizontal Split** (`⊟` top-and-bottom panes) with dual mini-page preview cards, **Change** document/page selectors, **Swap (`⇄`)**, and **Sync scroll and zoom**.

### `v1.5.0` — 2026-11-14 (Smart In-Place PDF Text Editor & Typo Fixer)
- **New Features Integrated:**
  - **Edit Existing PDF Text (`edittext`, Shortcut `E`):** Click any text in an open PDF to automatically detect its font family (`Helvetica` / `Courier` / `Times`), bold/italic weight, exact point size (`pt`), ink color, paper background color, and text opacity (`js/text-edit.js`).
  - **Seamless In-Place Masking & Floating Editor:** Launches an inline floating input directly over the clicked text span, masks the original typo with the sampled paper background color, and renders the edited text in the matched font, size, color, and opacity on both the live SVG canvas (`js/overlay-draw.js`) and exported PDFs (`js/exporter.js`).
  - **Text Opacity Inspector Control:** Added `#prop-text-opacity` (`10%–100%`) in the Properties & Style panel (`index.html`, `js/markup-props.js`).

### `v1.4.0` — 2026-11-14 (Baseline Audit, Hardening & Blank PDF Creator)
- **Upstream Alignment:** Full parity audit against Open PDF Studio AEC tools.
- **New Features Integrated:**
  - **Create Blank PDF (`CREATE PDF`):** Added support for Letter, Legal, Tabloid (11×17), A4, A3, ARCH D (24×36), and ARCH E (36×48) sheets in Portrait/Landscape with Plain, Engineering Grid, and Lined Note templates (`js/tools-ui.js`, `js/workbench-ui.js`).
  - **Smooth Region Zoom & Zoom History:** Added marquee region zoom (`Z` or `Shift+Drag`), 60fps ease-out cubic zoom-and-pan transitions (`animateZoomTransition`), Zoom Back stack (`#btn-zoom-back`), Fit Whole Page, and offscreen double-buffered rendering (`js/pdf-engine.js`).
  - **Collapsible & Pinnable Properties Drawer:** Added collapse/expand toggle (`»` / `« PROPERTIES`) and pin state persistence for the right inspector panel (`js/workbench-ui.js`).
  - **Drawing-Aware Find & Auto-OCR (`Ctrl+F`):** Added spatial bounding-box highlights on canvas, markup text search, and Tesseract.js OCR fallback for scanned/SHX drawings (`js/search.js`).
  - **Multi-Leader Callouts & Arrows:** Added `+ Leader` support so a single callout or arrow can point to multiple drawing elements (`js/overlay.js`, `js/overlay-draw.js`, `js/exporter.js`).
- **Hardening & Bug Fixes (`bcf74fb`):**
  - Fixed `hexToRgb` parameter handling for Highlight and Sticky Note PDF exports in `js/exporter.js`.
  - Added custom rectangle fill/opacity and arrowhead style (`closed`, `open`, `dot`, `slash`, `both`) rendering to `exportAnnotatedPdf()`.
  - Protected `state.pdfBytes` against `ArrayBuffer` detachment across all PDF/CAD tools using `.slice().buffer`.
  - Fixed order-independent cutout area & volume (`CY` / `m³`) deductions in `js/takeoff.js` and `js/ui.js`.
  - Verified all 33 ES modules (`node --check`), DOM ID bindings (`0` missing IDs), and 10 automated test suites.

---

## Bi-Weekly Upstream Sync Log

### Sync #4 — 2026-12-15 (`v1.10.0` Bi-Weekly Sync: Style Painter, Multi-Select/Grouping, Arbitrary Rotation, Print Page Tiling & DWFx Support)
- **Sync Date:** `2026-12-15`
- **Target Version:** `v1.10.0`
- **Upstream Changes Detected (`OpenAEC-Foundation/open-pdf-studio`):**
  - **`OpenAEC-Foundation/open-pdf-studio` (`v2026.49.x` – `v2026.51.1`):** *Copy Style*, *Paste Style*, and *Style painter* carrying blend modes and visual properties; persistent blend mode defaults; `Shift + click` selection toggle; `Ctrl+G` / `Ctrl+Shift+G` collections, arrange forward/backward, and locking; arbitrary polyline/freehand rotation and arc horizontal/vertical flipping; open-circle line ending style; double-click completion on area/perimeter measurements; print dialog page tiling across multiple sheets; multi-file opening and direct DWFx opening as PDF.
- **Features / Fixes Integrated into RSN PDF Studio:**
  - Modular `js/style-painter.js` (174 lines): `Copy Style`, `Paste Style`, interactive `Paint` cursor mode, and `Set Default` persistence (`localStorage`) including PDF blend modes.
  - Modular `js/markup-arrange.js` (199 lines): `Shift + Click` multi-selection toggle, `Ctrl+G` / `Ctrl+Shift+G` grouping, `Bring Forward` (`Ctrl+]`) / `Send Backward` (`Ctrl+[`), markup `Lock / Unlock`, arbitrary-angle rotation for all shapes (including polylines/freehand strokes), and `arcSweep` mirroring on `Flip H` / `Flip V`.
  - Modular `js/dwfx-to-pdf.js` (170 lines): client-side `.dwfx` (OpenXPS) to native PDF converter wired into `js/doc-manager.js` `openFiles()` and multi-file canvas drop (`js/main.js`).
  - Upgraded `js/print-engine.js` (230 lines) & `#print-scale-modal` with multi-sheet `Page Tiling` (`Letter`, `Tabloid`, `A4`, `A3`, `0.25"` overlap, live tile count preview).
  - Updated `js/state.js`, `js/markup-props.js`, `js/exporter.js`, `js/overlay.js`, `js/overlay-draw.js`, `js/symbol-palette.js`, `js/context-menu.js`, `js/ui.js`, `workbench.css`, and `index.html` with `open-circle` arrowheads and double-click vertex deduplication.
- **Verification & Test Suite Status:**
  - Verified all 44 ES modules with `node --check` (`0` syntax errors).
  - Verified static DOM ID bindings across all 44 JS modules (`0` missing newly added or static markup IDs; 2 pre-existing dynamically mounted overlay/frame IDs).
  - Verified unit checks for `style-painter.js` and `markup-arrange.js` (`Shift+Click` toggle, group/ungroup, arc flip sweep toggle, arbitrary rotation, z-order shift, style copy/apply) passed (`UNIT_CHECKS_PASSED`).

---

### Sync #3 — 2026-12-01 (`v1.9.0` Bi-Weekly Sync: Cloud Notes, 16 PDF Blend Modes, Callout Recovery, Default Page Display & Spacebar Pan)
- **Sync Date:** `2026-12-01`
- **Target Version:** `v1.9.0`
- **Upstream Changes Detected (`OpenAEC-Foundation/open-pdf-studio`):**
  - **`OpenAEC-Foundation/open-pdf-studio` (`v2026.47.x` – `v2026.48.29`):** Attached notes/text boxes on revision clouds with anchored leader lines; rich-text callout recovery; all 16 PDF blend modes in appearance panel; Page Display preferences (*Fit Page*, *Fit Width*, custom zoom on open); Pages panel active thumbnail tracking; Spacebar panning.
- **Features / Fixes Integrated into RSN PDF Studio:**
  - Modular `js/markup-helpers.js` (175 lines): all 16 PDF blend modes (`PDF_BLEND_MODES` + `withPdfBlendMode` `ExtGState` `/BM` export), `recoverCalloutText()`, and `closestRectPerimeterPoint()` + SVG/PDF anchored Revision Cloud note rendering.
  - Modular `js/viewport-prefs.js` (96 lines): persistent `DEFAULT ON OPEN` display preferences (`Fit Width`, `Fit Page`, fixed/custom zoom) wired into `loadPdfA()`, plus momentary `Spacebar` canvas panning (`overlay.js`, `workbench.css`).
  - Updated `js/markup-props.js`, `js/overlay-draw.js`, `js/exporter.js`, `js/geometry.js`, `js/state.js`, `js/ui.js`, `js/main.js`, and `index.html` with `#prop-blend-mode`, `#layout-default-display`, cloud `+ Note` support, and sticky active-page thumbnail scrolling.
- **Verification & Test Suite Status:**
  - Verified all 41 ES modules with `node --check` (`0` syntax errors).
  - Verified `markup-helpers.js` unit checks (`16` blend modes, rich-text callout recovery, perimeter edge anchoring) passed.
  - Verified static DOM ID bindings across all 41 JS files (`0` missing newly added or static markup IDs; 2 pre-existing dynamically mounted overlay/frame IDs).

---

### Sync #2 — 2026-11-15 (`v1.8.0` Bi-Weekly Sync: Composite Revision Diff, Signature Verification, Print to Scale & BOQ Reporting)
- **Sync Date:** `2026-11-15`
- **Target Version:** `v1.8.0`
- **Upstream Changes Detected (`OpenAEC-Foundation/open-pdf-studio`):**
  - **`OpenAEC-Foundation/open-pdf-studio` (`v2026.45.0`):** Dual-mode revision comparison (side-by-side and color-coded overlay difference with change tracking), 1:1 true scale technical drawing printing without margin distortion, takeoff BOQ reporting.
- **Features / Fixes Integrated into RSN PDF Studio:**
  - Full composite revision difference engine (`js/compare.js`) with Red/Cyan and Red/Green diff palettes, unchanged geometry slate blending, and live % area difference / pixel count readout.
  - Digital signature verification and security dictionary auditor (`js/signature.js`, `#sig-verify-modal`): `/ByteRange` coverage, SHA-256 fingerprint, post-signing modification detection, audit certificate JSON export.
  - True scale technical drawing print engine (`js/print-engine.js`, `#print-scale-modal`, `Ctrl+P`) rendering 300 DPI vector plot quality at 1:1 scale with annotations baked in.
  - AcroForm form data export to JSON & CSV (`js/pdf-tools-extra.js`).
  - Itemized Markdown BOQ Submittal Takeoff Report generator (`js/takeoff.js`) with professional certification sign-off block.
- **Verification & Test Suite Status:**
  - Verified all 39 ES modules with `node --check` (`0` syntax errors).
  - Verified all DOM ID bindings (`0` missing static IDs).
  - All modular source files maintained under strict line limits (<250 lines per modular engine, <300 lines per existing UI module).

---

### Sync #1 — 2026-11-14 (`v1.4.0` Verification & Upstream Baseline)
- **Sync Date:** `2026-11-14`
- **Target Version:** `v1.4.0`
- **Upstream Changes Detected:**
  - **`OpenAEC-Foundation/open-pdf-studio` (`v2026.45.0`):** CAD vector DWG/DXF import & export with scale preservation, drawing-aware OCR text search, AEC callouts/stamps/clouds, and direct plan scaling.
- **Features / Fixes Integrated into RSN PDF Studio:**
  - Non-destructive `ArrayBuffer` cloning (`.slice().buffer`) across all PDF/CAD tools so underlying document bytes are never mutated or detached in memory.
  - Full 5-category dropdown workbench header (`All tools ▾`, `Edit ▾`, `Convert ▾`, `E-Sign ▾`, `Measure & CAD ▾`), collapsible/pinnable Properties drawer, smooth 60fps region zoom, Blank PDF creator (including ARCH D & ARCH E engineering sheets), and multi-leader callouts/arrows.
- **Verification & Test Suite Status:** All 33 ES modules (`node --check`) and 10 automated test suites passed.

---

> **Automated Check Template (Appended Every 2 Weeks on the 1st & 15th):**
> - **Sync Date:** `YYYY-MM-DD`
> - **Target Version:** `v1.x.y`
> - **Upstream Changes Detected (`OpenAEC-Foundation/open-pdf-studio`):**
> - **Features / Fixes Integrated into RSN PDF Studio:**
> - **Verification & Test Suite Status:**
