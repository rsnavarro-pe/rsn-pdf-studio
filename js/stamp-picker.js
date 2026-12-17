/**
 * Visual Stamp Picker Drawer (DYNAMIC, SIGN HERE, STANDARD BUSINESS)
 */
import { state, setTool, notify } from './state.js';

const STAMP_GROUPS = [
  {
    title: 'DYNAMIC',
    kind: 'dynamic',
    items: [
      { id: 'RSN APPROVED', label: 'APPROVED', color: '#16a34a' },
      { id: 'CONFIDENTIAL', label: 'CONFIDENTIAL', color: '#dc2626' },
      { id: 'RECEIVED', label: 'RECEIVED', color: '#16a34a' },
      { id: 'RSN REVIEWED', label: 'REVIEWED', color: '#16a34a' },
      { id: 'REVISED', label: 'REVISED', color: '#2563eb' },
    ],
  },
  {
    title: 'SIGN HERE',
    kind: 'chevron',
    items: [
      { id: 'ACCEPTED', label: 'ACCEPTED', color: '#3f9c00' },
      { id: 'INITIAL HERE', label: 'INITIAL HERE', color: '#d96b00' },
      { id: 'REJECTED', label: 'REJECTED', color: '#dc2626' },
      { id: 'SIGN HERE', label: 'SIGN HERE', color: '#d96b00' },
      { id: 'WITNESS', label: 'WITNESS', color: '#d96b00' },
    ],
  },
  {
    title: 'STANDARD BUSINESS',
    kind: 'standard',
    items: [
      { id: 'APPROVED', label: 'APPROVED', color: '#16a34a' },
      { id: 'COMPLETED', label: 'COMPLETED', color: '#16a34a' },
      { id: 'CONFIDENTIAL', label: 'CONFIDENTIAL', color: '#dc2626' },
      { id: 'DRAFT', label: 'DRAFT', color: '#2563eb' },
      { id: 'FINAL', label: 'FINAL', color: '#16a34a' },
      { id: 'FOR CONSTRUCTION', label: 'FOR CONSTRUCTION', color: '#0284c7' },
      { id: 'PRELIMINARY', label: 'PRELIMINARY', color: '#d97706' },
      { id: 'AS-BUILT', label: 'AS-BUILT', color: '#0d9488' },
      { id: 'NOT APPROVED', label: 'NOT APPROVED', color: '#dc2626' },
      { id: 'VOID', label: 'VOID', color: '#dc2626' },
    ],
  },
];

export function openStampPicker() {
  let panel = document.getElementById('stamp-picker-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'stamp-picker-panel';
    panel.className = 'stamp-picker-panel';
    panel.innerHTML = `
      <div class="stamp-picker-head">
        <strong>Add a stamp</strong>
        <button type="button" id="stamp-picker-close" class="btn-icon btn-sm" title="Close">✕</button>
      </div>
      <p class="stamp-picker-sub">Choose a stamp, then click on the page to place it.</p>
      <div id="stamp-picker-body" class="stamp-picker-body"></div>
    `;
    document.body.appendChild(panel);
    panel.querySelector('#stamp-picker-close').addEventListener('click', () => panel.classList.add('hidden'));
  }

  const body = panel.querySelector('#stamp-picker-body');
  body.innerHTML = '';
  STAMP_GROUPS.forEach((grp) => {
    const h = document.createElement('div');
    h.className = 'stamp-grp-title';
    h.textContent = grp.title;
    body.appendChild(h);

    grp.items.forEach((it) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = state.stampType === it.id && state.activeTool === 'stamp';
      btn.className = `stamp-pick-btn stamp-kind-${grp.kind}${active ? ' active' : ''}`;
      btn.style.setProperty('--st-col', it.color);
      btn.innerHTML = grp.kind === 'dynamic'
        ? `<span class="st-main">${it.label}</span><span class="st-sub">By ${state.defaultAuthor || 'name'} at time, date</span>`
        : `<span class="st-main">${it.label}</span>`;
      btn.addEventListener('click', () => {
        state.stampType = it.id;
        const sel = document.getElementById('prop-stamp');
        if (sel) sel.value = it.id;
        setTool('stamp');
        notify();
        openStampPicker();
      });
      body.appendChild(btn);
    });
  });

  panel.classList.remove('hidden');
}

export function initStampPicker() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tool="stamp"], [data-tool-id="stamp"]');
    if (btn) openStampPicker();
  });
}
