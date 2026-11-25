/**
 * BARQ First-Run Onboarding Coach Marks
 * Three quiet, bilingual, skippable steps over the real UI:
 * 1) Place a part, 2) Draw a wire, 3) Press play.
 */

import { i18n as defaultI18n } from './i18n.js';

const STORAGE_KEY = 'barq.onboarding.done';

export function createOnboarding(opts = {}) {
  const i18n = opts.i18n ?? defaultI18n;
  const doc = 'doc' in opts
    ? opts.doc
    : (typeof globalThis.document !== 'undefined' ? globalThis.document : null);
  const storage = 'storage' in opts
    ? opts.storage
    : (typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null);

  let stepIndex = 0;
  let cardEl = null;
  let pulseEl = null;
  let offLang = null;
  let onKeyDown = null;
  let onResize = null;

  const steps = [
    {
      anchorId: 'barq-palette',
      fallbackAnchorId: 'barq-tog-palette',
      titleKey: 'shell:onboard.1.title',
      bodyKey: 'shell:onboard.1.body',
      placement: 'beside-start',
      maxRingHeight: 88,
    },
    {
      anchorId: 'barq-stage',
      titleKey: 'shell:onboard.2.title',
      bodyKey: 'shell:onboard.2.body',
      placement: 'center-stage',
    },
    {
      anchorId: 'barq-play-btn',
      titleKey: 'shell:onboard.3.title',
      bodyKey: 'shell:onboard.3.body',
      placement: 'below-anchor',
    },
  ];

  function isDone() {
    try {
      return storage?.getItem?.(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function markDone() {
    try {
      storage?.setItem?.(STORAGE_KEY, '1');
    } catch {}
  }

  function cleanup() {
    cardEl?.remove();
    pulseEl?.remove();
    cardEl = null;
    pulseEl = null;
    if (offLang) {
      offLang();
      offLang = null;
    }
    if (onKeyDown && doc) {
      doc.removeEventListener('keydown', onKeyDown);
      onKeyDown = null;
    }
    if (onResize && typeof globalThis.window !== 'undefined') {
      globalThis.window.removeEventListener('resize', onResize);
      onResize = null;
    }
  }

  function positionCard() {
    if (!doc || !cardEl) return;
    const step = steps[stepIndex];
    let anchor = doc.getElementById(step.anchorId);
    if ((!anchor || anchor.offsetWidth === 0 || anchor.offsetHeight === 0) && step.fallbackAnchorId) {
      anchor = doc.getElementById(step.fallbackAnchorId);
    }
    const vw = doc.documentElement.clientWidth || 1200;
    const vh = doc.documentElement.clientHeight || 800;
    const isRtl = i18n.dir === 'rtl';

    cardEl.style.top = '';
    cardEl.style.left = '';
    cardEl.style.right = '';
    cardEl.style.bottom = '';
    cardEl.style.transform = '';

    if (pulseEl) {
      pulseEl.hidden = true;
    }

    if (!anchor || anchor.offsetWidth === 0 || anchor.offsetHeight === 0 || vw < 720) {
      cardEl.style.bottom = '64px';
      cardEl.style.left = '50%';
      cardEl.style.transform = 'translateX(-50%)';
      return;
    }

    const r = anchor.getBoundingClientRect();
    const cw = Math.min(310, vw - 32);

    if (step.placement === 'beside-start') {
      const top = Math.min(vh - 180, Math.max(60, r.top + 24));
      cardEl.style.top = `${top}px`;
      if (isRtl) {
        const right = vw - r.left + 14;
        cardEl.style.right = `${Math.max(16, Math.min(vw - cw - 16, right))}px`;
      } else {
        const left = r.right + 14;
        cardEl.style.left = `${Math.max(16, Math.min(vw - cw - 16, left))}px`;
      }
    } else if (step.placement === 'below-anchor') {
      const top = Math.min(vh - 180, r.bottom + 12);
      const center = r.left + r.width / 2;
      const left = Math.max(16, Math.min(vw - cw - 16, center - cw / 2));
      cardEl.style.top = `${top}px`;
      cardEl.style.left = `${left}px`;
    } else {
      cardEl.style.top = `${Math.max(64, r.top + 24)}px`;
      cardEl.style.left = `${Math.max(16, Math.min(vw - cw - 16, r.left + r.width / 2 - cw / 2))}px`;
    }

    if (pulseEl && step.placement !== 'center-stage') {
      const targetSub = step.maxRingHeight
        ? (anchor.querySelector('input, .be-pal-search, .be-pal-head, .bq-label') || anchor)
        : anchor;
      const tr = targetSub.getBoundingClientRect();
      const ringH = step.maxRingHeight ? Math.min(tr.height + 8, step.maxRingHeight) : (tr.height + 8);
      pulseEl.hidden = false;
      pulseEl.style.top = `${Math.max(2, tr.top - 4)}px`;
      pulseEl.style.left = `${Math.max(2, tr.left - 4)}px`;
      pulseEl.style.width = `${Math.max(24, tr.width + 8)}px`;
      pulseEl.style.height = `${Math.max(24, ringH)}px`;
    }
  }

  function render() {
    if (!doc) return;
    if (!cardEl) {
      const host = doc.getElementById('barq-coach') || doc.body;
      pulseEl = doc.createElement('div');
      pulseEl.className = 'bq-coach-ring';
      pulseEl.setAttribute('aria-hidden', 'true');

      cardEl = doc.createElement('aside');
      cardEl.className = 'bq-panel bq-panel--brass bq-coach-card';
      cardEl.setAttribute('role', 'dialog');
      cardEl.setAttribute('aria-live', 'polite');

      host.append(pulseEl, cardEl);
      offLang = i18n.on(() => render());
      onKeyDown = (e) => {
        if (e.key === 'Escape') {
          markDone();
          cleanup();
        }
      };
      doc.addEventListener('keydown', onKeyDown);
      if (typeof globalThis.window !== 'undefined') {
        onResize = () => positionCard();
        globalThis.window.addEventListener('resize', onResize);
      }
    }

    const step = steps[stepIndex];
    const isLast = stepIndex === steps.length - 1;

    cardEl.replaceChildren();

    const meta = doc.createElement('div');
    meta.className = 'bq-coach-meta';
    const counter = doc.createElement('span');
    counter.className = 'bq-label bq-brass';
    counter.textContent = i18n.t('shell:onboard.step', { n: stepIndex + 1, total: steps.length });

    const skipBtn = doc.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'bq-btn bq-btn--sm bq-btn--ghost';
    skipBtn.textContent = i18n.t('shell:onboard.skip');
    skipBtn.addEventListener('click', () => {
      markDone();
      cleanup();
    });
    meta.append(counter, skipBtn);

    const title = doc.createElement('div');
    title.className = 'bq-coach-title';
    title.textContent = i18n.t(step.titleKey);

    const body = doc.createElement('p');
    body.className = 'bq-coach-body';
    body.textContent = i18n.t(step.bodyKey);

    const foot = doc.createElement('div');
    foot.className = 'bq-coach-foot';

    const dots = doc.createElement('div');
    dots.className = 'bq-coach-dots';
    steps.forEach((_, idx) => {
      const d = doc.createElement('span');
      d.className = 'bq-coach-dot' + (idx === stepIndex ? ' is-active' : '');
      dots.appendChild(d);
    });

    const nextBtn = doc.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'bq-btn bq-btn--sm bq-btn--primary';
    nextBtn.textContent = isLast ? i18n.t('shell:onboard.done') : i18n.t('shell:onboard.next');
    nextBtn.addEventListener('click', () => {
      if (isLast) {
        markDone();
        cleanup();
      } else {
        stepIndex++;
        render();
      }
    });

    foot.append(dots, nextBtn);
    cardEl.append(meta, title, body, foot);
    positionCard();
  }

  function start(force = false) {
    if (!doc) return false;
    if (!force && isDone()) return false;
    stepIndex = 0;
    render();
    return true;
  }

  function stop(persistDone = true) {
    if (persistDone) markDone();
    cleanup();
  }

  return { start, stop, isDone, markDone };
}
