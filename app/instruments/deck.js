/**
 * The Observatory Deck (`#barq-deck`) shell:
 * Hosts pinned and full instruments with tab bar, quick launcher, split view,
 * unpin-to-lens, collapse/expand, and bilingual empty state.
 */

import { svgIcon } from './render.js';
import { createScopePanel } from './scope-panel.js';
import { createDmmPanel } from './dmm-panel.js';
import { createFgenPanel, createPsuPanel } from './source-panels.js';
import { createBodePanel } from './bode-panel.js';
import { createCurvePanel } from './curve-panel.js';
import { createLogicPanel } from './logic-panel.js';

const DECK_KINDS = ['scope', 'dmm', 'fgen', 'psu', 'bode', 'logic', 'curve'];

function formatKindHtml(label) {
  return String(label).replace(/(I–V|I-V)/g, '<span class="bq-ltr">$1</span>');
}

export function createDeck(deckEl, ctxObj) {
  const { i18n, onOpenKind, onCloseInst, onUnpinInst } = ctxObj;
  const panels = new Map(); // id -> panel controller
  let activeId = null;
  let splitId = null;
  let splitMode = false;
  let collapsed = false;

  deckEl.classList.add('bi-deck');
  deckEl.innerHTML = `
    <div class="bi-deck-bar">
      <div class="bi-deck-title-wrap">
        <span class="bi-deck-title bq-label">${i18n.t('deck.title')}</span>
      </div>
      <div class="bi-deck-tabs" role="tablist"></div>
      <div class="bi-deck-tools">
        <div class="bi-launcher">
          ${DECK_KINDS.map((k) => `
            <button type="button" class="bi-btn bi-add-kind" data-kind="${k}" title="${i18n.t(`kind.${k}`)}" aria-label="${i18n.t(`kind.${k}`)}">
              ${svgIcon(k, 'bq-icon--sm')}
              <span>${formatKindHtml(i18n.t(`kind.${k}`))}</span>
            </button>
          `).join('')}
        </div>
        <button type="button" class="bi-btn bi-split-btn" title="${i18n.t('deck.split')}" aria-label="${i18n.t('deck.split')}">
          ${svgIcon('split', 'bq-icon--sm')}
        </button>
        <button type="button" class="bi-btn bi-collapse-btn" title="${i18n.t('deck.collapse')}" aria-label="${i18n.t('deck.collapse')}">
          ${svgIcon('chevron', 'bq-icon--sm')}
        </button>
      </div>
    </div>
    <div class="bi-deck-stage">
      <div class="bi-deck-empty bq-empty">
        <div class="bq-empty-figure">${svgIcon('scope', 'bq-icon--lg')}</div>
        <div class="bq-empty-title">${i18n.t('deck.emptyTitle')}</div>
        <div class="bq-empty-desc">${i18n.t('deck.emptyHint')}</div>
      </div>
      <div class="bi-deck-slots"></div>
    </div>
  `;

  const tabsEl = deckEl.querySelector('.bi-deck-tabs');
  const emptyEl = deckEl.querySelector('.bi-deck-empty');
  const slotsEl = deckEl.querySelector('.bi-deck-slots');
  const splitBtn = deckEl.querySelector('.bi-split-btn');
  const collapseBtn = deckEl.querySelector('.bi-collapse-btn');

  deckEl.querySelectorAll('.bi-add-kind').forEach((b) => {
    b.addEventListener('click', () => onOpenKind?.(b.dataset.kind));
  });

  splitBtn.addEventListener('click', () => {
    splitMode = !splitMode;
    splitBtn.classList.toggle('is-active', splitMode);
    syncLayout();
  });

  collapseBtn.addEventListener('click', () => {
    collapsed = !collapsed;
    deckEl.classList.toggle('is-collapsed', collapsed);
    collapseBtn.title = i18n.t(collapsed ? 'deck.expand' : 'deck.collapse');
  });

  function buildPanelFor(inst) {
    const instCtx = {
      ...ctxObj,
      onTargetChange: (nextTarget) => ctxObj.onTargetChange?.(nextTarget, inst),
      onStateChange: () => ctxObj.onStateChange?.(inst),
    };
    switch (inst.kind) {
      case 'scope': return createScopePanel(inst, instCtx);
      case 'dmm': return createDmmPanel(inst, instCtx);
      case 'fgen': return createFgenPanel(inst, instCtx);
      case 'psu': return createPsuPanel(inst, instCtx);
      case 'bode': return createBodePanel(inst, instCtx);
      case 'curve': return createCurvePanel(inst, instCtx);
      case 'logic': return createLogicPanel(inst, instCtx);
      default: return createScopePanel(inst, instCtx);
    }
  }

  function addInstrument(inst) {
    if (panels.has(inst.id)) {
      focusInstrument(inst.id);
      return panels.get(inst.id);
    }
    const panel = buildPanelFor(inst);
    const slot = document.createElement('section');
    slot.className = 'bi-deck-slot';
    slot.dataset.instId = inst.id;
    slot.setAttribute('role', 'tabpanel');
    slot.appendChild(panel.el);
    slotsEl.appendChild(slot);
    panels.set(inst.id, { inst, panel, slot });

    if (!activeId) activeId = inst.id;
    else if (splitMode && !splitId && activeId !== inst.id) splitId = inst.id;
    else activeId = inst.id;

    if (collapsed) {
      collapsed = false;
      deckEl.classList.remove('is-collapsed');
    }
    syncLayout();
    return panels.get(inst.id);
  }

  function removeInstrument(id) {
    const entry = panels.get(id);
    if (!entry) return;
    entry.panel.destroy?.();
    entry.slot.remove();
    panels.delete(id);
    if (activeId === id) {
      const next = [...panels.keys()][0] || null;
      activeId = next;
    }
    if (splitId === id) splitId = null;
    syncLayout();
  }

  function focusInstrument(id) {
    if (!panels.has(id)) return;
    if (splitMode && activeId && activeId !== id) {
      splitId = activeId;
    }
    activeId = id;
    if (collapsed) {
      collapsed = false;
      deckEl.classList.remove('is-collapsed');
    }
    syncLayout();
  }

  function syncLayout() {
    const hasAny = panels.size > 0;
    deckEl.classList.toggle('is-empty', !hasAny);
    emptyEl.style.display = hasAny ? 'none' : 'flex';
    slotsEl.style.display = hasAny ? 'grid' : 'none';
    slotsEl.classList.toggle('is-split', splitMode && panels.size >= 2);

    tabsEl.innerHTML = '';
    for (const [id, entry] of panels.entries()) {
      const { inst, slot } = entry;
      const isPrimary = id === activeId;
      const isSecond = splitMode && panels.size >= 2 && id === (splitId && splitId !== activeId ? splitId : [...panels.keys()].find((k) => k !== activeId));
      slot.style.display = (isPrimary || isSecond) ? 'flex' : 'none';

      const tab = document.createElement('div');
      tab.className = `bi-deck-tab ${isPrimary ? 'is-active' : isSecond ? 'is-split' : ''}`;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(isPrimary));
      const targetTag = inst.target?.net || inst.target?.part || '';
      tab.innerHTML = `
        <button type="button" class="bi-tab-select">
          ${svgIcon(inst.kind, 'bq-icon--sm')}
          <span>${formatKindHtml(i18n.t(`kind.${inst.kind}`))}</span>
          ${targetTag ? `<code class="bi-tab-tag bq-mono bq-num">${targetTag}</code>` : ''}
        </button>
        ${(inst.kind === 'scope' || inst.kind === 'dmm') ? `
          <button type="button" class="bi-tab-act bi-tab-unpin" title="${i18n.t('deck.unpin')}" aria-label="${i18n.t('deck.unpin')}">${svgIcon('unpin', 'bq-icon--sm')}</button>
        ` : ''}
        <button type="button" class="bi-tab-act bi-tab-close" title="${i18n.t('deck.close')}" aria-label="${i18n.t('deck.close')}">${svgIcon('close', 'bq-icon--sm')}</button>
      `;

      tab.querySelector('.bi-tab-select').addEventListener('click', () => focusInstrument(id));
      tab.querySelector('.bi-tab-unpin')?.addEventListener('click', (e) => { e.stopPropagation(); onUnpinInst?.(id); });
      tab.querySelector('.bi-tab-close').addEventListener('click', (e) => { e.stopPropagation(); onCloseInst?.(id); });
      tabsEl.appendChild(tab);
    }
  }

  function renderFrame() {
    if (collapsed) return;
    for (const [id, entry] of panels.entries()) {
      if (entry.slot.style.display !== 'none') {
        entry.panel.renderFrame?.();
      }
    }
  }

  function refreshAll() {
    syncLayout();
    for (const entry of panels.values()) {
      entry.panel.refreshTargets?.();
    }
  }

  function updateLanguage() {
    deckEl.querySelector('.bi-deck-title').textContent = i18n.t('deck.title');
    deckEl.querySelector('.bq-empty-title').textContent = i18n.t('deck.emptyTitle');
    deckEl.querySelector('.bq-empty-desc').textContent = i18n.t('deck.emptyHint');
    deckEl.querySelectorAll('.bi-add-kind').forEach((b) => {
      const lbl = i18n.t(`kind.${b.dataset.kind}`);
      b.title = lbl;
      b.setAttribute('aria-label', lbl);
      b.querySelector('span').innerHTML = formatKindHtml(lbl);
    });
    splitBtn.title = i18n.t('deck.split');
    collapseBtn.title = i18n.t(collapsed ? 'deck.expand' : 'deck.collapse');
    for (const entry of panels.values()) entry.panel.updateLanguage?.();
    syncLayout();
  }

  syncLayout();

  return {
    addInstrument,
    removeInstrument,
    focusInstrument,
    renderFrame,
    refreshAll,
    updateLanguage,
    getPanel(id) { return panels.get(id)?.panel; },
    destroy() {
      for (const entry of panels.values()) entry.panel.destroy?.();
      panels.clear();
      deckEl.innerHTML = '';
    },
  };
}
