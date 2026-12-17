/**
 * Markup Review Status, Punch List CSV Export & Shareable Tool Chest (.json)
 */
import { state, pushHistory, notify } from './state.js';
import { triggerDownload } from './pdf-tools-org.js';

export const MARKUP_STATUSES = ['Open', 'In Review', 'Resolved', 'Approved', 'Rejected'];

export function ensureMarkupMeta(m) {
  if (!m) return;
  if (!m.status) m.status = 'Open';
  if (m.author == null) m.author = state.defaultAuthor || 'RSN Engineer';
  if (!m.createdAt) m.createdAt = new Date().toISOString().slice(0, 10);
  if (m.assignee == null) m.assignee = '';
  if (m.dueDate == null) m.dueDate = '';
}

export function syncPunchListProps() {
  const m = state.markups.find((x) => x.id === state.selectedId);
  const st = document.getElementById('prop-status');
  const au = document.getElementById('prop-author');
  const asg = document.getElementById('prop-assignee');
  const due = document.getElementById('prop-due-date');
  const expBtn = document.getElementById('btn-export-punchlist');
  if (expBtn) expBtn.disabled = !state.pdfBytes || state.markups.length === 0;
  if (!st || !au || !asg || !due) return;

  if (!m) {
    st.value = 'Open';
    au.value = state.defaultAuthor || 'RSN Engineer';
    asg.value = '';
    due.value = '';
    st.disabled = asg.disabled = due.disabled = true;
    return;
  }
  ensureMarkupMeta(m);
  st.disabled = asg.disabled = due.disabled = false;
  st.value = m.status;
  au.value = m.author;
  asg.value = m.assignee;
  due.value = m.dueDate;
}

export function exportPunchListCsv() {
  if (!state.markups.length) return;
  const rows = [['Item #', 'Page', 'Type', 'Comment / Detail', 'Status', 'Assignee', 'Due Date', 'Author', 'Created']];
  state.markups.forEach((m, i) => {
    ensureMarkupMeta(m);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    rows.push([i + 1, m.page, m.type.toUpperCase(), esc(m.text || m.type), esc(m.status), esc(m.assignee), esc(m.dueDate), esc(m.author), esc(m.createdAt)]);
  });
  const csv = rows.map((r) => r.join(',')).join('\n');
  const base = (state.pdfName || 'drawing').replace(/\.pdf$/i, '');
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `${base}_punchlist.csv`);
}

export function initPunchListProps() {
  const bindField = (id, key) => {
    document.getElementById(id)?.addEventListener('change', (e) => {
      const m = state.markups.find((x) => x.id === state.selectedId);
      if (!m) {
        if (key === 'author') state.defaultAuthor = e.target.value;
        return;
      }
      pushHistory();
      ensureMarkupMeta(m);
      m[key] = e.target.value;
      notify();
    });
  };
  bindField('prop-status', 'status');
  bindField('prop-author', 'author');
  bindField('prop-assignee', 'assignee');
  bindField('prop-due-date', 'dueDate');

  document.getElementById('btn-export-punchlist')?.addEventListener('click', exportPunchListCsv);

  document.getElementById('btn-export-toolchest')?.addEventListener('click', () => {
    const payload = { app: 'RSN PDF Studio', version: 1, exportedAt: new Date().toISOString(), customSymbols: state.customSymbols || [] };
    triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), 'rsn-tool-chest.json');
  });

  document.getElementById('toolchest-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const items = Array.isArray(data.customSymbols) ? data.customSymbols : (Array.isArray(data) ? data : []);
      if (!items.length) return;
      const existing = new Set((state.customSymbols || []).map((s) => s.id));
      items.forEach((it) => { if (it?.code && !existing.has(it.id)) state.customSymbols.push(it); });
      notify();
      document.getElementById('symbol-search')?.dispatchEvent(new Event('input'));
    } catch (_) { /* ignore invalid JSON */ }
  });
}
