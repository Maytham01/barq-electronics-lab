/**
 * BARQ | بَرْق — Guided University Labs Module (CONTRACT §9).
 * Mounts into `#barq-labs` via `mount(el, app)`.
 * Zero external dependencies; relative ES module imports only.
 */

import { LABS, COURSES, getLab } from './catalog/index.js';
import { registerLabStrings, tr } from './strings.js';
import {
  gradeStep,
  gradeQuestion,
  extractMeasurement,
  gradeLabHeadless,
} from './grader.js';
import { renderRichMath, onKatexReady } from './katex.js';
import { renderCircuitSvg } from './schematic-svg.js';
import { openPrintableReport, downloadLabJson } from './report.js';
import { encodeShare } from '../model/share.js';
import { formatEng } from './units.js';

const STORAGE_KEY = 'barq.labs.progress.v1';

function ensureLabsStylesheet() {
  if (typeof document === 'undefined' || !document.head) return;
  const href = new URL('./styles.css', import.meta.url).href;
  const exists = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
    .some((l) => l.href === href);
  if (exists) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

function cloneDoc(doc) {
  try {
    return structuredClone(doc);
  } catch {
    return JSON.parse(JSON.stringify(doc));
  }
}

function loadSavedProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveAllProgress(all) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota / private mode
  }
}

let cachedEnginesPromise = null;
async function getEngines() {
  if (!cachedEnginesPromise) {
    cachedEnginesPromise = Promise.all([
      import('../model/compile.js'),
      import('../engine/analog/index.js'),
      import('../engine/devices/index.js'),
      import('../engine/digital/index.js'),
    ]).then(([comp, ana, dev, dig]) => ({
      compile: comp.compile,
      createCircuit: ana.createCircuit,
      devices: dev.devices,
      createDigital: dig.createDigital,
      parts: dig.parts,
    }));
  }
  return cachedEnginesPromise;
}

function formatExpectedLabel(chk) {
  if (!chk) return '—';
  if (chk.expect && typeof chk.expect === 'object' && !Array.isArray(chk.expect)) {
    return chk.expect.label || 'custom';
  }
  if (typeof chk.expect === 'number') {
    return formatEng(chk.expect, chk.unit || '');
  }
  return String(chk.expect);
}

/**
 * Mount the University Labs browser and interactive runner into `el`.
 * @param {HTMLElement} el
 * @param {object} app
 */
export function mount(el, app = {}) {
  if (!el) return {};
  ensureLabsStylesheet();
  registerLabStrings(app.i18n);

  const saved = loadSavedProgress();

  const state = {
    view: 'browser', // 'browser' | 'runner'
    courseFilter: 'all',
    query: '',
    activeLabId: null,
    activeTab: 'theory', // 'theory' | 'procedure' | 'questions'
    teacherMode: false,
    showKeys: false,
    lockHints: false,
    openHints: new Set(),
    stepStates: {}, // { [stepId]: { input, passed, result } }
    questionStates: {}, // { [idx]: { input, passed, result } }
    conclusion: '',
    meta: {
      studentName: saved._meta?.studentName || '',
      studentId: saved._meta?.studentId || '',
      university: saved._meta?.university || '',
      instructor: saved._meta?.instructor || '',
      date: new Date().toISOString().slice(0, 10),
    },
    elapsedSec: 0,
    completedSummary: false,
    progressByLab: saved.labs || {},
  };

  let timerHandle = null;
  let simCache = null; // { labId, docHash, simResults }

  const lang = () => (app.i18n?.lang === 'ar' || document.documentElement.lang === 'ar' ? 'ar' : 'en');
  const pick = (obj) => {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    const l = lang();
    return obj[l] || obj.en || obj.ar || '';
  };
  const t = (key, vars) => tr(app.i18n, key, vars);

  function persistLabState() {
    if (!state.activeLabId) return;
    const lab = getLab(state.activeLabId);
    if (!lab) return;
    const stats = computeProgress(lab);
    state.progressByLab[lab.id] = {
      stepStates: state.stepStates,
      questionStates: state.questionStates,
      conclusion: state.conclusion,
      elapsedSec: state.elapsedSec,
      completed: stats.done === stats.total && stats.total > 0,
      scorePct: stats.scorePct,
      updatedAt: new Date().toISOString(),
    };
    saveAllProgress({
      _meta: state.meta,
      labs: state.progressByLab,
    });
  }

  function computeProgress(lab) {
    const stepChecks = (lab.steps || []).filter((s) => s.check);
    const qs = lab.questions || [];
    const total = stepChecks.length + qs.length;
    let passed = 0;
    for (const s of stepChecks) {
      if (state.stepStates[s.id]?.passed) passed++;
    }
    for (let i = 0; i < qs.length; i++) {
      if (state.questionStates[i]?.passed) passed++;
    }
    const scorePct = total > 0 ? Math.round((passed / total) * 100) : 100;
    return { done: passed, total, scorePct };
  }

  function stopTimer() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function startTimer() {
    stopTimer();
    timerHandle = setInterval(() => {
      if (state.view !== 'runner' || el.hidden) return;
      state.elapsedSec += 1;
      const timerEl = el.querySelector('[data-lab-timer]');
      if (timerEl) {
        const m = Math.floor(state.elapsedSec / 60);
        const s = state.elapsedSec % 60;
        timerEl.textContent = `${m}:${String(s).padStart(2, '0')}`;
      }
    }, 1000);
  }

  function loadCircuitIntoApp(lab) {
    const doc = cloneDoc(lab.circuit);
    simCache = null;
    if (app.history && typeof app.history.reset === 'function') {
      app.history.reset(doc);
    }
    if (app.bus) {
      app.bus.emit('doc:loaded', { doc, reason: 'lab', labId: lab.id });
    }
    if (app.session && typeof app.session.load === 'function' && (!app.bus || typeof app.session.scrubToTime !== 'function')) {
      try {
        app.session.load(doc);
      } catch {
        // ignore if worker is still starting
      }
    }
    setTimeout(() => app.editor?.fit?.(), 40);
  }

  function openLab(labId, { loadCircuit = true } = {}) {
    const lab = getLab(labId);
    if (!lab) return false;
    state.activeLabId = lab.id;
    state.view = 'runner';
    state.activeTab = 'theory';
    state.openHints = new Set();
    state.completedSummary = false;
    simCache = null;

    const prev = state.progressByLab[lab.id];
    state.stepStates = prev?.stepStates ? cloneDoc(prev.stepStates) : {};
    state.questionStates = prev?.questionStates ? cloneDoc(prev.questionStates) : {};
    state.conclusion = prev?.conclusion || '';
    state.elapsedSec = prev?.elapsedSec || 0;

    if (loadCircuit) {
      loadCircuitIntoApp(lab);
    }
    if (app.bus) {
      app.bus.emit('lab:start', { lab: lab.id });
    }
    startTimer();
    render();
    return true;
  }

  async function runSimForLab(lab) {
    const doc = cloneDoc(app.history?.doc && app.history.doc.parts?.length ? app.history.doc : lab.circuit);
    const engines = await getEngines();
    const res = gradeLabHeadless({ ...lab, circuit: doc }, engines);
    simCache = { labId: lab.id, simResults: res.simResults || {} };
    return simCache.simResults;
  }

  function makeButton(label, cls, onClick, iconName = null) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    if (iconName && app.ui?.icon) {
      btn.appendChild(app.ui.icon(iconName, { size: 'sm' }));
    }
    const span = document.createElement('span');
    span.textContent = label;
    btn.appendChild(span);
    btn.addEventListener('click', onClick);
    return btn;
  }

  function renderHeader(root) {
    const head = document.createElement('div');
    head.className = 'bl-head';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'bl-head-title-wrap';
    const h = document.createElement('h3');
    h.className = 'bl-title';
    const sub = document.createElement('div');
    sub.className = 'bl-subtitle';

    if (state.view === 'runner' && state.activeLabId) {
      const lab = getLab(state.activeLabId);
      h.textContent = pick(lab?.title);
      sub.textContent = `${pick(lab?.course)} · ${t('browser.level', { n: lab?.level ?? 1 })}`;
    } else {
      h.textContent = t('panel.title');
      sub.textContent = t('panel.subtitle');
    }
    titleWrap.append(h, sub);

    const actions = document.createElement('div');
    actions.className = 'bl-head-actions';

    const teacherBtn = document.createElement('button');
    teacherBtn.type = 'button';
    teacherBtn.className = 'bq-btn bq-btn--sm bq-btn--ghost';
    teacherBtn.setAttribute('aria-pressed', String(state.teacherMode));
    teacherBtn.textContent = t('teacher.toggle');
    teacherBtn.addEventListener('click', () => {
      state.teacherMode = !state.teacherMode;
      render();
    });
    actions.appendChild(teacherBtn);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bq-icon-btn';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      if (app.store?.patch) app.store.patch('panels', { labs: false });
      else el.hidden = true;
    });
    actions.appendChild(closeBtn);

    head.append(titleWrap, actions);
    root.appendChild(head);
  }

  function renderBrowser(root) {
    const body = document.createElement('div');
    body.className = 'bl-body';

    // Search row
    const searchRow = document.createElement('div');
    searchRow.className = 'bl-search-row';
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'bq-input bq-input--sm';
    input.placeholder = t('browser.searchPlaceholder');
    input.value = state.query;
    input.addEventListener('input', (ev) => {
      state.query = ev.target.value || '';
      renderLabCards();
    });
    searchRow.appendChild(input);
    body.appendChild(searchRow);

    // Course pills
    const coursesWrap = document.createElement('div');
    coursesWrap.className = 'bl-courses';
    coursesWrap.setAttribute('role', 'group');

    const makeCourseBtn = (id, label) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bl-course-pill';
      btn.textContent = label;
      btn.setAttribute('aria-pressed', String(state.courseFilter === id));
      btn.addEventListener('click', () => {
        state.courseFilter = id;
        render();
      });
      return btn;
    };

    coursesWrap.appendChild(makeCourseBtn('all', t('browser.allCourses')));
    for (const c of COURSES) {
      coursesWrap.appendChild(makeCourseBtn(c.id, pick(c.title)));
    }
    body.appendChild(coursesWrap);

    const listEl = document.createElement('div');
    listEl.className = 'bl-lab-list';
    body.appendChild(listEl);

    function renderLabCards() {
      const q = state.query.trim().toLowerCase();
      const filtered = LABS.filter((lab) => {
        if (state.courseFilter !== 'all' && lab.courseId !== state.courseFilter) return false;
        if (!q) return true;
        const hay = `${lab.id} ${lab.title?.ar || ''} ${lab.title?.en || ''} ${lab.summary?.ar || ''} ${lab.summary?.en || ''} ${lab.course?.ar || ''} ${lab.course?.en || ''}`.toLowerCase();
        return hay.includes(q);
      });

      if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'bq-empty';
        empty.textContent = t('browser.empty');
        listEl.replaceChildren(empty);
        return;
      }

      listEl.replaceChildren(...filtered.map((lab) => {
        const savedLab = state.progressByLab[lab.id];
        const card = document.createElement('article');
        card.className = 'bl-lab-card';

        const top = document.createElement('div');
        top.className = 'bl-lab-card-top';

        const chips = document.createElement('div');
        chips.className = 'bl-meta-chips';

        const courseChip = document.createElement('span');
        courseChip.className = 'bl-chip bl-chip--brass';
        courseChip.textContent = pick(lab.course);
        chips.appendChild(courseChip);

        const lvlChip = document.createElement('span');
        lvlChip.className = 'bl-chip';
        lvlChip.textContent = t('browser.level', { n: lab.level });
        chips.appendChild(lvlChip);

        const minChip = document.createElement('span');
        minChip.className = 'bl-chip bl-mono';
        minChip.textContent = t('browser.minutes', { m: lab.minutes });
        chips.appendChild(minChip);

        if (savedLab?.completed) {
          const doneChip = document.createElement('span');
          doneChip.className = 'bl-chip bl-chip--ok';
          doneChip.textContent = `${t('browser.completed')} (${savedLab.scorePct ?? 100}%)`;
          chips.appendChild(doneChip);
        }

        top.appendChild(chips);

        const title = document.createElement('h4');
        title.className = 'bl-lab-card-title';
        title.textContent = pick(lab.title);

        const summary = document.createElement('p');
        summary.className = 'bl-lab-card-summary';
        renderRichMath(summary, pick(lab.summary));

        const foot = document.createElement('div');
        foot.className = 'bl-lab-card-foot';

        const idTag = document.createElement('span');
        idTag.className = 'bl-mono';
        idTag.style.fontSize = '11px';
        idTag.style.color = 'var(--ink-3)';
        idTag.textContent = lab.id;

        const hasProgress = savedLab && Object.keys(savedLab.stepStates || {}).length > 0;
        const startBtn = makeButton(
          hasProgress && !savedLab.completed ? t('browser.resume') : t('browser.start'),
          'bq-btn bq-btn--sm bq-btn--primary',
          () => openLab(lab.id)
        );
        foot.append(idTag, startBtn);

        card.append(top, title, summary, foot);
        return card;
      }));
    }

    renderLabCards();
    root.appendChild(body);
  }

  function renderTeacherPanel(lab) {
    const box = document.createElement('div');
    box.className = 'bl-teacher-box';

    const title = document.createElement('strong');
    title.textContent = t('teacher.title');
    box.appendChild(title);

    const row = document.createElement('div');
    row.className = 'bl-step-tools';

    row.appendChild(
      makeButton(
        state.showKeys ? t('teacher.hideKey') : t('teacher.showKey'),
        'bq-btn bq-btn--sm bq-btn--outline',
        () => { state.showKeys = !state.showKeys; render(); }
      )
    );

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'bq-btn bq-btn--sm bq-btn--ghost';
    lockBtn.setAttribute('aria-pressed', String(state.lockHints));
    lockBtn.textContent = t('teacher.lockHints');
    lockBtn.addEventListener('click', () => {
      state.lockHints = !state.lockHints;
      render();
    });
    row.appendChild(lockBtn);

    row.appendChild(
      makeButton(t('teacher.shareLink'), 'bq-btn bq-btn--sm bq-btn--ghost', async () => {
        const url = new URL(window.location.href);
        url.searchParams.set('lab', lab.id);
        try {
          const hash = encodeShare(lab.circuit);
          if (hash) url.hash = `share=${hash}`;
        } catch { /* ignore */ }
        try {
          await navigator.clipboard.writeText(url.toString());
          app.toast?.('ok', t('teacher.linkCopied'));
        } catch {
          app.toast?.('info', url.toString());
        }
      })
    );

    row.appendChild(
      makeButton(t('teacher.exportJson'), 'bq-btn bq-btn--sm bq-btn--ghost', () => {
        const stats = computeProgress(lab);
        downloadLabJson({
          lab,
          meta: state.meta,
          stepStates: state.stepStates,
          questionStates: state.questionStates,
          conclusion: state.conclusion,
          elapsedSec: state.elapsedSec,
          scorePct: stats.scorePct,
        });
      })
    );

    box.appendChild(row);
    return box;
  }

  function renderTheoryTab(body, lab) {
    if (state.teacherMode) body.appendChild(renderTeacherPanel(lab));

    // Objectives
    const objSec = document.createElement('section');
    objSec.className = 'bl-section';
    const objH = document.createElement('h4');
    objH.textContent = t('runner.objectives');
    const objUl = document.createElement('ul');
    objUl.className = 'bl-list';
    for (const item of lab.objectives?.[lang()] || lab.objectives?.en || []) {
      const li = document.createElement('li');
      renderRichMath(li, item);
      objUl.appendChild(li);
    }
    objSec.append(objH, objUl);

    // Equipment
    const eqSec = document.createElement('section');
    eqSec.className = 'bl-section';
    const eqH = document.createElement('h4');
    eqH.textContent = t('runner.equipment');
    const eqUl = document.createElement('ul');
    eqUl.className = 'bl-list';
    for (const eq of lab.equipment || []) {
      const li = document.createElement('li');
      const qty = eq.qty > 1 ? ` ×${eq.qty}` : '';
      li.textContent = `${pick(eq.label)} (${eq.type}${qty})`;
      eqUl.appendChild(li);
    }
    eqSec.append(eqH, eqUl);

    // Theory
    const thSec = document.createElement('section');
    thSec.className = 'bl-section';
    const thH = document.createElement('h4');
    thH.textContent = t('runner.theory');
    const thBody = document.createElement('div');
    thBody.className = 'bl-theory';
    renderRichMath(thBody, pick(lab.theory));
    thSec.append(thH, thBody);

    // Schematic SVG preview
    const svgSec = document.createElement('section');
    svgSec.className = 'bl-section';
    const svgH = document.createElement('h4');
    svgH.textContent = t('report.schematic');
    const svgWrap = document.createElement('div');
    svgWrap.className = 'bl-svg-preview';
    const theme = document.documentElement.dataset.theme === 'day' ? 'day' : 'night';
    svgWrap.innerHTML = renderCircuitSvg(lab.circuit, { theme, height: 210 });
    svgSec.append(svgH, svgWrap);

    body.append(objSec, eqSec, thSec, svgSec);
  }

  function renderProcedureTab(body, lab) {
    if (state.teacherMode) body.appendChild(renderTeacherPanel(lab));

    const steps = lab.steps || [];
    steps.forEach((step, idx) => {
      const st = state.stepStates[step.id] || {};
      const card = document.createElement('article');
      card.className = 'bl-step-card';
      if (st.passed === true) card.classList.add('is-passed');
      else if (st.passed === false) card.classList.add('is-failed');

      const head = document.createElement('div');
      head.className = 'bl-step-head';

      const num = document.createElement('span');
      num.className = 'bl-step-num';
      num.textContent = t('runner.stepOf', { i: idx + 1, n: steps.length });

      const statusChip = document.createElement('span');
      statusChip.className = `bl-chip ${st.passed === true ? 'bl-chip--ok' : st.passed === false ? 'bl-chip--err' : ''}`;
      statusChip.textContent = st.passed === true ? t('status.pass') : st.passed === false ? t('status.fail') : t('status.pending');

      head.append(num, statusChip);

      const textEl = document.createElement('div');
      textEl.className = 'bl-step-text';
      renderRichMath(textEl, pick(step.text));

      const tools = document.createElement('div');
      tools.className = 'bl-step-tools';

      if (step.do?.highlight?.length) {
        tools.appendChild(
          makeButton(t('runner.highlight'), 'bq-btn bq-btn--sm bq-btn--ghost', () => {
            app.editor?.highlight?.(step.do.highlight, { style: 'pulse', ms: 2600 });
          })
        );
      }

      if (step.do?.open) {
        tools.appendChild(
          makeButton(t('runner.openInstrument'), 'bq-btn bq-btn--sm bq-btn--ghost', () => {
            app.instruments?.open?.(step.do.open.kind, step.do.open.target, {});
          })
        );
      }

      if (step.do?.set) {
        tools.appendChild(
          makeButton(t('runner.applySetting'), 'bq-btn bq-btn--sm bq-btn--outline', () => {
            const { part: partId, key, value } = step.do.set;
            if (app.history?.apply) {
              app.history.apply({ op: 'set', id: partId, path: `params.${key}`, value });
            }
            app.session?.setParam?.(partId, key, value);
            simCache = null;
          })
        );
      }

      if (step.hints && !state.lockHints) {
        const isOpen = state.openHints.has(step.id);
        tools.appendChild(
          makeButton(isOpen ? t('runner.hideHint') : t('runner.hint'), 'bq-btn bq-btn--sm bq-btn--ghost', () => {
            if (state.openHints.has(step.id)) state.openHints.delete(step.id);
            else state.openHints.add(step.id);
            render();
          })
        );
      }

      card.append(head, textEl);
      if (tools.childElementCount > 0) card.appendChild(tools);

      if (step.hints && state.openHints.has(step.id) && !state.lockHints) {
        const hint = document.createElement('div');
        hint.className = 'bl-hint-box';
        renderRichMath(hint, pick(step.hints));
        card.appendChild(hint);
      }

      if (step.check) {
        const checkRow = document.createElement('div');
        checkRow.className = 'bl-check-row';

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.dir = 'auto';
        inp.className = 'bq-input bq-input--sm';
        inp.placeholder = t('runner.inputPlaceholder');
        inp.value = st.input ?? '';
        inp.setAttribute('aria-label', `${step.id} reading`);

        const evaluateValue = (rawVal) => {
          const result = gradeStep(step, rawVal, simCache?.simResults || null);
          state.stepStates[step.id] = {
            input: rawVal,
            passed: Boolean(result.ok),
            result,
          };
          persistLabState();
          if (app.bus) {
            app.bus.emit('lab:step', { lab: lab.id, step: step.id, ok: result.ok });
          }
          render();
        };

        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            evaluateValue(inp.value);
          }
        });

        const checkBtn = makeButton(t('runner.check'), 'bq-btn bq-btn--sm bq-btn--primary', () => {
          evaluateValue(inp.value);
        });

        checkRow.append(inp, checkBtn);

        if (step.check.kind === 'measure' || step.check.kind === 'analyze') {
          const simBtn = makeButton(t('runner.readFromSim'), 'bq-btn bq-btn--sm bq-btn--outline', async () => {
            simBtn.disabled = true;
            try {
              const simResults = await runSimForLab(lab);
              const val = extractMeasurement(simResults, step.check.target);
              const display = Number.isFinite(val) ? formatEng(val, step.check.unit || '') : String(val ?? '');
              evaluateValue(Number.isFinite(val) ? val : display);
            } finally {
              simBtn.disabled = false;
            }
          });
          checkRow.appendChild(simBtn);
        }

        card.appendChild(checkRow);

        if (st.result) {
          const fb = document.createElement('div');
          fb.className = `bl-feedback ${st.passed ? 'bl-feedback--ok' : 'bl-feedback--err'}`;
          if (st.passed) {
            const errTxt = Number.isFinite(st.result.errorPct)
              ? ` · ${t('runner.errorPct', { err: st.result.errorPct.toFixed(2) })}`
              : '';
            fb.textContent = `${t('runner.passed')}${errTxt}`;
          } else {
            fb.textContent = pick(st.result.reason) || t('runner.failed');
          }
          card.appendChild(fb);
        }

        if (state.teacherMode && state.showKeys) {
          const keyBox = document.createElement('div');
          keyBox.className = 'bl-key-note bl-mono';
          keyBox.textContent = `${t('teacher.answerKey')}: ${formatExpectedLabel(step.check)}`;
          card.appendChild(keyBox);
        }
      }

      body.appendChild(card);
    });
  }

  function renderQuestionsTab(body, lab) {
    if (state.teacherMode) body.appendChild(renderTeacherPanel(lab));

    const stats = computeProgress(lab);
    if (state.completedSummary || (stats.done === stats.total && stats.total > 0)) {
      const banner = document.createElement('div');
      banner.className = 'bl-complete-banner';
      const title = document.createElement('strong');
      title.textContent = t('complete.title');
      const scoreLine = document.createElement('div');
      scoreLine.className = 'bl-mono';
      scoreLine.style.fontSize = 'var(--text-sm)';
      scoreLine.textContent = `${t('complete.score')}: ${stats.scorePct}% (${stats.done}/${stats.total})`;
      banner.append(title, scoreLine);
      body.appendChild(banner);
    }

    // Discussion Questions
    const qSec = document.createElement('section');
    qSec.className = 'bl-section';
    const qH = document.createElement('h4');
    qH.textContent = t('runner.questionsTitle');
    qSec.appendChild(qH);

    (lab.questions || []).forEach((q, idx) => {
      const qs = state.questionStates[idx] || {};
      const qBox = document.createElement('div');
      qBox.className = 'bl-step-card';
      if (qs.passed === true) qBox.classList.add('is-passed');
      else if (qs.passed === false) qBox.classList.add('is-failed');

      const qText = document.createElement('div');
      qText.className = 'bl-step-text';
      renderRichMath(qText, `**Q${idx + 1}.** ${pick(q.q)}`);

      const row = document.createElement('div');
      row.className = 'bl-check-row';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.dir = 'auto';
      inp.className = 'bq-input bq-input--sm';
      inp.placeholder = t('runner.inputPlaceholder');
      inp.value = qs.input ?? '';

      const submit = () => {
        const res = gradeQuestion(q, inp.value);
        state.questionStates[idx] = { input: inp.value, passed: Boolean(res.ok), result: res };
        persistLabState();
        render();
      };
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });

      const btn = makeButton(t('runner.submitQuestion'), 'bq-btn bq-btn--sm bq-btn--primary', submit);
      row.append(inp, btn);
      qBox.append(qText, row);

      if (qs.result) {
        const fb = document.createElement('div');
        fb.className = `bl-feedback ${qs.passed ? 'bl-feedback--ok' : 'bl-feedback--err'}`;
        fb.textContent = qs.passed ? t('runner.passed') : (pick(qs.result.reason) || t('runner.failed'));
        qBox.appendChild(fb);
      }

      if (state.teacherMode && state.showKeys) {
        const keyBox = document.createElement('div');
        keyBox.className = 'bl-key-note bl-mono';
        keyBox.textContent = `${t('teacher.answerKey')}: ${formatEng(q.answer, q.unit || '')}`;
        qBox.appendChild(keyBox);
      }

      qSec.appendChild(qBox);
    });
    body.appendChild(qSec);

    // Student Metadata & Conclusion
    const repSec = document.createElement('section');
    repSec.className = 'bl-section';
    const repH = document.createElement('h4');
    repH.textContent = t('report.title');

    const grid = document.createElement('div');
    grid.className = 'bl-form-grid';

    const metaFields = [
      ['studentName', t('report.studentName')],
      ['studentId', t('report.studentId')],
      ['university', t('report.university')],
      ['instructor', t('report.instructor')],
    ];
    for (const [key, labelText] of metaFields) {
      const f = document.createElement('div');
      f.className = 'bl-field';
      const lbl = document.createElement('label');
      lbl.textContent = labelText;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'bq-input bq-input--sm';
      inp.value = state.meta[key] || '';
      inp.addEventListener('input', (e) => {
        state.meta[key] = e.target.value;
        persistLabState();
      });
      f.append(lbl, inp);
      grid.appendChild(f);
    }

    const concLbl = document.createElement('label');
    concLbl.style.fontSize = '11px';
    concLbl.style.color = 'var(--ink-2)';
    concLbl.textContent = t('runner.conclusionLabel');

    const concArea = document.createElement('textarea');
    concArea.className = 'bl-textarea';
    concArea.placeholder = t('runner.conclusionPlaceholder');
    concArea.value = state.conclusion;
    concArea.addEventListener('input', (e) => {
      state.conclusion = e.target.value;
      persistLabState();
    });

    const actions = document.createElement('div');
    actions.className = 'bl-step-tools';

    actions.appendChild(
      makeButton(t('runner.finish'), 'bq-btn bq-btn--sm bq-btn--primary', () => {
        state.completedSummary = true;
        persistLabState();
        const st = computeProgress(lab);
        app.bus?.emit('lab:complete', { lab: lab.id, scorePct: st.scorePct });
        render();
      })
    );

    actions.appendChild(
      makeButton(t('complete.openReport'), 'bq-btn bq-btn--sm bq-btn--outline', () => {
        const st = computeProgress(lab);
        openPrintableReport({
          lab,
          lang: lang(),
          meta: state.meta,
          stepStates: state.stepStates,
          questionStates: state.questionStates,
          conclusion: state.conclusion,
          elapsedSec: state.elapsedSec,
          scorePct: st.scorePct,
        });
      })
    );

    actions.appendChild(
      makeButton(t('complete.exportJson'), 'bq-btn bq-btn--sm bq-btn--ghost', () => {
        const st = computeProgress(lab);
        downloadLabJson({
          lab,
          meta: state.meta,
          stepStates: state.stepStates,
          questionStates: state.questionStates,
          conclusion: state.conclusion,
          elapsedSec: state.elapsedSec,
          scorePct: st.scorePct,
        });
      })
    );

    repSec.append(repH, grid, concLbl, concArea, actions);
    body.appendChild(repSec);
  }

  function renderRunner(root) {
    const lab = getLab(state.activeLabId);
    if (!lab) {
      state.view = 'browser';
      renderBrowser(root);
      return;
    }

    const bar = document.createElement('div');
    bar.className = 'bl-runner-bar';

    const leftBtns = document.createElement('div');
    leftBtns.className = 'bl-step-tools';
    leftBtns.appendChild(
      makeButton(t('runner.back'), 'bq-btn bq-btn--sm bq-btn--ghost', () => {
        stopTimer();
        state.view = 'browser';
        render();
      })
    );
    leftBtns.appendChild(
      makeButton(t('runner.loadCircuit'), 'bq-btn bq-btn--sm bq-btn--outline', () => {
        loadCircuitIntoApp(lab);
        app.toast?.('ok', t('runner.loadCircuit'));
      })
    );

    const stats = computeProgress(lab);
    const rightStats = document.createElement('div');
    rightStats.className = 'bl-progress-wrap';

    const m = Math.floor(state.elapsedSec / 60);
    const s = state.elapsedSec % 60;
    const timerSpan = document.createElement('span');
    timerSpan.className = 'bl-mono';
    timerSpan.setAttribute('data-lab-timer', '1');
    timerSpan.textContent = `${m}:${String(s).padStart(2, '0')}`;

    const track = document.createElement('div');
    track.className = 'bl-progress-track';
    const fill = document.createElement('div');
    fill.className = 'bl-progress-fill';
    fill.style.inlineSize = `${stats.scorePct}%`;
    track.appendChild(fill);

    const progLabel = document.createElement('span');
    progLabel.className = 'bl-mono';
    progLabel.textContent = `${stats.done}/${stats.total}`;

    rightStats.append(timerSpan, track, progLabel);
    bar.append(leftBtns, rightStats);
    root.appendChild(bar);

    // Tabs
    const tabs = document.createElement('div');
    tabs.className = 'bl-tabs';
    tabs.setAttribute('role', 'tablist');
    const tabDefs = [
      ['theory', t('runner.tab.theory')],
      ['procedure', t('runner.tab.procedure')],
      ['questions', t('runner.tab.questions')],
    ];
    for (const [id, label] of tabDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bl-tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(state.activeTab === id));
      btn.textContent = label;
      btn.addEventListener('click', () => {
        state.activeTab = id;
        render();
      });
      tabs.appendChild(btn);
    }
    root.appendChild(tabs);

    const body = document.createElement('div');
    body.className = 'bl-body';
    if (state.activeTab === 'theory') renderTheoryTab(body, lab);
    else if (state.activeTab === 'procedure') renderProcedureTab(body, lab);
    else renderQuestionsTab(body, lab);

    root.appendChild(body);
  }

  function render() {
    const root = document.createElement('div');
    root.className = 'bl-root';
    renderHeader(root);
    if (state.view === 'runner') renderRunner(root);
    else renderBrowser(root);
    el.replaceChildren(root);
  }

  // Deep link ?lab=<id>
  try {
    const qLab = new URLSearchParams(window.location.search).get('lab');
    if (qLab && getLab(qLab)) {
      if (app.store?.patch) app.store.patch('panels', { labs: true });
      openLab(qLab, { loadCircuit: false });
      let loadedByBus = false;
      const off = app.bus?.once?.('doc:loaded', (ev) => {
        if (ev?.reason !== 'lab') {
          loadedByBus = true;
          const l = getLab(qLab);
          if (l) loadCircuitIntoApp(l);
        }
      });
      setTimeout(() => {
        if (!loadedByBus) {
          off?.();
          const l = getLab(qLab);
          if (l) loadCircuitIntoApp(l);
        }
      }, 250);
    } else {
      render();
    }
  } catch {
    render();
  }

  app.i18n?.on?.(() => render());
  app.bus?.on?.('lang:changed', () => render());
  app.bus?.on?.('theme:changed', () => render());
  onKatexReady(() => render());

  return {
    openLab,
    getProgress: (labId) => {
      const lab = getLab(labId || state.activeLabId);
      return lab ? computeProgress(lab) : null;
    },
    destroy() {
      stopTimer();
    },
  };
}
