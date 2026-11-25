/**
 * BARQ Schematic Inspector (`#barq-inspector`).
 * Engineering-notation parameter inputs with logarithmic drag-scrubbing,
 * custom A11-styled enum/model dropdowns, bilingual descriptions, validation,
 * and live telemetry readouts from `sim:frame` / `sim:topology`.
 */

import { getCatalog, getConnectivity, formatEng, parseAndValidateParam } from './adapter.js';
import { initEditorI18n } from './strings.js';
import { renderPaletteGlyph, resolveCanvasColors } from './symbols/index.js';
import { buildDeleteOps, buildMirrorOps, buildPlacePartOps, buildRotateOps, serializeClipboard } from './ops.js';

const PART_DESCRIPTIONS = {
  GND:     { ar: 'مرجع الجهد الصفري للدارة (العقدة 0). تحتاجه جميع الدارات التماثلية.', en: 'Zero-volt circuit reference node (0). Required for analog simulation.' },
  VCC:     { ar: 'سكة تغذية بجهد مستمر ثابت مرتبطة بالأرضي.', en: 'Fixed positive DC supply rail referenced to ground.' },
  LABEL:   { ar: 'يربط جميع النقاط الحاملة للاسم نفسه كهربائياً دون رسم سلك.', en: 'Electrically joins all points sharing the same net name.' },
  R:       { ar: 'عنصر أومي خطّي يحدّ من التيار ويقسّم الجهد وفق قانون أوم.', en: 'Linear ohmic element obeying V = I·R.' },
  POT:     { ar: 'مقاومة ثلاثية الأطراف بمنزلق متحرّك قابل للسحب أثناء التشغيل.', en: 'Three-terminal variable divider with interactive live wiper knob.' },
  C:       { ar: 'يخزّن الطاقة في مجال كهربائي؛ I = C·dV/dt.', en: 'Stores energy in an electric field; I = C·dV/dt.' },
  CPOL:    { ar: 'مكثّف عالي السعة مستقطَب؛ يظهر تنبيهاً إذا عُكس جهده أو تجاوز vmax.', en: 'Polarized capacitor; warns if reverse-biased or exceeding vmax.' },
  L:       { ar: 'يخزّن الطاقة في مجال مغناطيسي؛ V = L·dI/dt.', en: 'Stores energy in a magnetic field; V = L·dI/dt.' },
  XFMR:    { ar: 'ملفّان مقترنان مغناطيسياً بنسبة لفّات n ومعامل اقتران k.', en: 'Magnetically coupled windings with turns ratio n and coupling k.' },
  VDC:     { ar: 'مصدر جهد مستمر مثالي يمكن تعديل جهده حيّاً.', en: 'Ideal DC voltage source with live adjustable voltage.' },
  BAT:     { ar: 'بطارية بجهد اسمي ومقاومة داخلية متسلسلة.', en: 'Electrochemical cell modeled with EMF and internal series resistance.' },
  IDC:     { ar: 'مصدر تيار مستمر مثالي يضخ تياراً ثابتاً من الطرف + إلى −.', en: 'Ideal DC current source forcing current from + through source to −.' },
  VSIN:    { ar: 'مولّد موجة جيبية متناوبة للتحليل الزمني والترددي (AC).', en: 'Sinusoidal AC voltage source for transient and AC frequency sweeps.' },
  VPULSE:  { ar: 'مولّد نبضات مربّعة بأزمنة صعود وهبوط وعرض ودورة محدّدة.', en: 'Trapezoidal pulse source with configurable rise, fall, width, and period.' },
  VPWL:    { ar: 'مصدر جهد خطّي متقطّع يُعرَّف بأزواج (الزمن، الجهد).', en: 'Piecewise-linear waveform defined by [time, voltage] breakpoints.' },
  FGEN:    { ar: 'مولّد إشارات متعدّد الأشكال (جيبية/مربّعة/مثلثية/سن منشار) قابل للتعديل الحيّ.', en: 'Live multi-waveform generator (sine, square, triangle, sawtooth).' },
  D:       { ar: 'ثنائي وصلة PN يسمح بمرور التيار في اتجاه واحد.', en: 'PN junction diode conducting in forward bias.' },
  ZD:      { ar: 'ثنائي زينر يُستخدم لتثبيت الجهد في الانحياز العكسي.', en: 'Zener breakdown diode used for voltage regulation.' },
  LED:     { ar: 'ثنائي باعث للضوء يتوهّج في المحاكاة بتناسب مع شدّة تياره الأمامي.', en: 'Light-emitting diode glowing in proportion to forward current.' },
  NPN:     { ar: 'ترانزستور ثنائي القطبية NPN للتكبير والتبديل.', en: 'NPN bipolar junction transistor for amplification and switching.' },
  PNP:     { ar: 'ترانزستور ثنائي القطبية PNP تكميلي.', en: 'Complementary PNP bipolar junction transistor.' },
  NMOS:    { ar: 'ترانزستور موسفت قناة-N يُتحكَّم به بجهد البوابة.', en: 'N-channel enhancement MOSFET controlled by gate-source voltage.' },
  PMOS:    { ar: 'ترانزستور موسفت قناة-P يُتحكَّم به بجهد البوابة.', en: 'P-channel enhancement MOSFET.' },
  OPAMP:   { ar: 'مضخّم عمليات تفاضلي بكسب عالٍ وحدود تغذية V+/V−.', en: 'Differential operational amplifier with configurable supply rails.' },
  TIMER555:{ ar: 'دارة المؤقّت الشهيرة 555 للتذبذب الأحادي والمستمر.', en: 'Classic 555 timer IC for astable oscillation and monostable pulses.' },
  SW:      { ar: 'مفتاح يدوي ثنائي الحالة؛ انقر عليه أثناء المحاكاة للتبديل.', en: 'Interactive SPST switch; click directly on the sky to toggle live.' },
  PB:      { ar: 'زر ضغط لحظي يغلق الدارة طالما بقي مضغوطاً.', en: 'Momentary push button; closes circuit while held down.' },
  SPDT:    { ar: 'مفتاح تحويل بثلاثة أطراف ينقل المشترك بين الطرفين أ وب.', en: 'Single-pole double-throw switch routing common between A and B.' },
  LAMP:    { ar: 'مصباح حراري يتوهّج من البرتقالي إلى الأبيض وفق القدرة المبدّدة.', en: 'Nonlinear filament lamp glowing warm amber to white with power.' },
  AMMETER: { ar: 'مقياس تيار مثالي بهبوط جهد صفري لقراءة تيار الفرع.', en: 'Zero-volt branch current sensor.' },
  CLOCK:   { ar: 'مصدر نبضات ساعة رقمية بتردد ونسبة تشغيل حيّين.', en: 'Digital clock oscillator with live frequency and duty cycle.' },
  LOGICIN: { ar: 'مفتاح دخل منطقي (0 أو 1) يُبدَّل بالنقر أثناء التشغيل.', en: 'Interactive digital logic source (0 / 1); click on canvas to toggle.' },
  LOGICOUT:{ ar: 'مصباح فحص رقمي يعرض 0 أو 1 أو X أو Z.', en: 'Digital logic state probe showing 0, 1, X, or Z.' },
  SEG7:    { ar: 'شاشة عرض سباعية القطع تضيء كل قطعة فيها من إشارة دخلها.', en: '7-segment LED display driven by individual logic inputs a–g.' },
  AND:     { ar: 'بوّابة منطقية تُخرج 1 فقط عندما تكون جميع مداخلها 1.', en: 'Logic gate outputting 1 only when all inputs are 1.' },
  OR:      { ar: 'بوّابة منطقية تُخرج 1 إذا كان أحد مداخلها على الأقل 1.', en: 'Logic gate outputting 1 when any input is 1.' },
  NAND:    { ar: 'بوّابة نفي وَ؛ عكس خرج بوّابة AND.', en: 'Universal inverted AND gate.' },
  NOR:     { ar: 'بوّابة نفي أو؛ عكس خرج بوّابة OR.', en: 'Universal inverted OR gate.' },
  XOR:     { ar: 'بوّابة أو الحصرية؛ تُخرج 1 عند اختلاف المداخل.', en: 'Exclusive-OR gate outputting 1 when inputs differ.' },
  XNOR:    { ar: 'بوّابة نفي أو الحصرية؛ تُخرج 1 عند تساوي المداخل.', en: 'Equivalence gate outputting 1 when inputs match.' },
  NOT:     { ar: 'عاكس منطقي يقلب الحالة بين 0 و 1.', en: 'Logic inverter complementing input 0 ↔ 1.' },
  BUF:     { ar: 'دارئ منطقي ينقل الإشارة مع تأخير انتشار مضبوط.', en: 'Non-inverting logic buffer with propagation delay.' },
  TRIBUF:  { ar: 'دارئ ثلاثي الحالة يدخل المعاوقة العالية (Z) عند التعطيل.', en: 'Tri-state buffer driving high-impedance Z when disabled.' },
  DFF:     { ar: 'قلّاب D متزامن يحفظ قيمة الدخل عند الحافة الصاعدة للساعة.', en: 'Rising-edge D flip-flop latching input D on clock edge.' },
  JKFF:    { ar: 'قلّاب JK متزامن يدعم التثبيت والتصفير والتبديل.', en: 'Edge-triggered JK flip-flop supporting set, reset, and toggle.' },
  TFF:     { ar: 'قلّاب T يبدّل حالته عند الحافة الصاعدة إذا كان T=1.', en: 'Toggle flip-flop inverting state on clock edge when T=1.' },
  SRLATCH: { ar: 'ماسِك ثنائي الاستقرار بمدخلي تثبيت (S) وتصفير (R).', en: 'Set-reset bistable latch.' },
  COUNTER4:{ ar: 'عدّاد ثنائي متزامن 4 بت يعدّ من 0 إلى 15 مع تصفير.', en: '4-bit synchronous binary counter (0–15) with reset.' },
  BCD7SEG: { ar: 'مفكّك شيفرة يحوّل دخل BCD رباعي البت إلى قطع الشاشة السباعية.', en: '4-bit BCD to 7-segment display decoder.' },
  SHIFT8:  { ar: 'مسجّل إزاحة تسلسلي 8 بت يتقدّم عند كل نبضة ساعة.', en: '8-bit serial-in parallel-out shift register.' },
  MUX2:    { ar: 'مضاعف إرسال 2 إلى 1 يختار أحد الدخلين عبر إشارة S.', en: '2-to-1 multiplexer selecting D0 or D1 via S.' },
  MUX4:    { ar: 'مضاعف إرسال 4 إلى 1 يختار من أربعة مداخل عبر S0 و S1.', en: '4-to-1 multiplexer selecting among 4 inputs via S0, S1.' },
  DEC2TO4: { ar: 'مفكّك شيفرة 2 إلى 4 يفعّل أحد المخارج الأربعة وفق الدخل الثنائي.', en: '2-to-4 binary decoder with optional enable.' },
  ADDER4:  { ar: 'جامع ثنائي 4 بت يجمع عددين رباعيي البت مع حمل داخل وخارج.', en: '4-bit binary full adder with carry-in and carry-out.' },
  COMP4:   { ar: 'مقارن رقمي 4 بت يحدّد A>B و A=B و A<B.', en: '4-bit magnitude comparator outputting >, =, < flags.' },
  REG4:    { ar: 'مسجّل بيانات متزامن 4 بت مع تمكين وتصفير.', en: '4-bit clocked register with enable and reset.' },
};

/**
 * Perceptual voltage-to-color mapper matching DESIGN.md §1 (--v-neg..--v-pos).
 */
export function voltageLightColor(v, theme = 'night') {
  const isDay = theme === 'day';
  if (!Number.isFinite(v)) return isDay ? '#546080' : '#2B3A67';
  if (v < -0.15) return isDay ? '#6A48E8' : '#8C6BFF';
  if (Math.abs(v) <= 0.15) return isDay ? '#546080' : '#2B3A67';
  if (v < 2.2) return isDay ? '#0F9B8E' : '#2FD3C6';
  if (v < 6.0) return isDay ? '#C2860A' : '#F2C14E';
  return isDay ? '#D94D22' : '#FF6A3D';
}

function createIconEl(name) {
  const iconsUrl = new URL('../ui/icons.svg', import.meta.url).href;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'bq-icon bq-icon--sm');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `${iconsUrl}#ico-${name}`);
  svg.appendChild(use);
  return svg;
}

const mountedMap = new WeakMap();

export function mount(el, app = {}) {
  if (!el) return {};
  if (mountedMap.has(el)) return mountedMap.get(el);

  const catalog = getCatalog(app);
  const i18n = initEditorI18n(app);
  const store = app.store;
  const bus = app.bus;

  const root = document.createElement('div');
  root.className = 'barq-insp-root';
  el.replaceChildren(root);

  let currentTopology = app.session?.topology || null;
  let latestFrame = app.session?.frame || null;
  let renderedKey = '';
  let livePinTargets = []; // DOM references updated smoothly on sim:frame without rebuilding DOM
  let livePowerEl = null;
  let liveWireTarget = null;
  let activeMenuCleanup = null;

  function closeDropdownMenu() {
    if (activeMenuCleanup) {
      activeMenuCleanup();
      activeMenuCleanup = null;
    }
  }

  function docNow() {
    return app.history?.doc ?? { parts: [], wires: [], probes: [] };
  }

  function effectivePart(part) {
    return app.editor?.getEffectivePart ? app.editor.getEffectivePart(part) : part;
  }

  function commitParam(partId, spec, value, { liveDrag = false } = {}) {
    const isRunning = store?.get?.('sim')?.status === 'running';
    if (spec.live && isRunning && app.session?.setParam) {
      app.session.setParam(partId, spec.key, value);
      app.editor?.setLiveParamOverride?.(partId, spec.key, value);
      return;
    }
    if (liveDrag) {
      // Live preview while dragging in idle mode without flooding undo stack
      app.editor?.setLiveParamOverride?.(partId, spec.key, value);
      return;
    }
    app.editor?.clearLiveParamOverride?.(partId, spec.key);
    app.history?.apply?.({ op: 'set', id: partId, path: `params.${spec.key}`, value });
  }

  function attachScrubBehavior(handleEl, inputEl, part, spec, unitBadge) {
    let dragging = false;
    let startX = 0;
    let startVal = 0;
    let latestVal = 0;

    const minV = spec.min ?? -1e12;
    const maxV = spec.max ?? 1e12;
    const useLog = Boolean(spec.log || (minV >= 0 && Number(part.params?.[spec.key] ?? spec.default) > 0 && maxV > 10));

    const roundSig = (num, sig = 3) => {
      if (num === 0 || !Number.isFinite(num)) return 0;
      return Number(num.toPrecision(sig));
    };

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragging = true;
      startX = e.clientX;
      const curRaw = effectivePart(part).params?.[spec.key] ?? spec.default;
      startVal = Number(curRaw) || spec.default || 1;
      latestVal = startVal;
      inputEl.closest('.bq-unit-input')?.classList.add('is-scrubbing');
      handleEl.setPointerCapture?.(e.pointerId);
    });

    handleEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const sensitivity = e.shiftKey ? 280 : 95;
      let next;
      if (useLog && startVal > 0) {
        const floorMin = minV > 0 ? minV : 1e-12;
        next = startVal * Math.pow(10, dx / sensitivity);
        next = Math.max(floorMin, Math.min(maxV, next));
      } else {
        const span = Number.isFinite(maxV - minV) && maxV - minV < 1e6 ? (maxV - minV) : Math.max(1, Math.abs(startVal) * 2);
        next = startVal + (dx / (sensitivity * 1.4)) * span;
        next = Math.max(minV, Math.min(maxV, next));
      }
      latestVal = roundSig(next, 3);
      inputEl.value = formatEng(latestVal, '');
      if (unitBadge) unitBadge.title = formatEng(latestVal, spec.unit || '');
      commitParam(part.id, spec, latestVal, { liveDrag: true });
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      inputEl.closest('.bq-unit-input')?.classList.remove('is-scrubbing');
      if (latestVal !== startVal) {
        commitParam(part.id, spec, latestVal, { liveDrag: false });
      } else {
        app.editor?.clearLiveParamOverride?.(part.id, spec.key);
      }
    };

    handleEl.addEventListener('pointerup', endDrag);
    handleEl.addEventListener('pointercancel', endDrag);
  }

  function createCustomDropdown(options, currentVal, onChange) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'barq-custom-select';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = String(currentVal);
    const chev = createIconEl('chevron-down');
    btn.append(labelSpan, chev);

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeDropdownMenu();
      const rect = btn.getBoundingClientRect();
      const menu = document.createElement('div');
      menu.className = 'bq-menu';
      menu.setAttribute('role', 'listbox');
      const menuW = Math.max(150, rect.width);
      menu.style.minInlineSize = `${menuW}px`;
      menu.style.top = `${Math.min(window.innerHeight - 200, rect.bottom + 4)}px`;
      menu.style.left = `${Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.left))}px`;

      for (const opt of options) {
        const itemBtn = document.createElement('button');
        itemBtn.type = 'button';
        itemBtn.className = 'bq-menu-item' + (String(opt) === String(currentVal) ? ' is-active' : '');
        itemBtn.setAttribute('role', 'option');
        itemBtn.setAttribute('aria-selected', String(opt) === String(currentVal) ? 'true' : 'false');
        itemBtn.textContent = String(opt);
        itemBtn.addEventListener('click', () => {
          closeDropdownMenu();
          labelSpan.textContent = String(opt);
          onChange(opt);
        });
        menu.appendChild(itemBtn);
      }

      document.body.appendChild(menu);
      const onDocClick = (ev) => {
        if (!menu.contains(ev.target) && ev.target !== btn) closeDropdownMenu();
      };
      const onEsc = (ev) => {
        if (ev.key === 'Escape') closeDropdownMenu();
      };
      setTimeout(() => {
        document.addEventListener('mousedown', onDocClick);
        document.addEventListener('keydown', onEsc);
      }, 0);
      activeMenuCleanup = () => {
        menu.remove();
        document.removeEventListener('mousedown', onDocClick);
        document.removeEventListener('keydown', onEsc);
      };
    });

    return btn;
  }

  function updateLiveTelemetry() {
    const theme = store?.get?.('theme') || 'night';
    const frame = latestFrame;
    const topo = currentTopology;

    const netV = new Map();
    const netDig = new Map();
    const pinI = new Map();
    const partP = new Map();

    if (frame && topo) {
      if (Array.isArray(topo.nets)) {
        for (let i = 0; i < topo.nets.length; i++) {
          const nid = topo.nets[i];
          if (frame.v && i < frame.v.length) netV.set(nid, frame.v[i]);
          if (frame.dig && i < frame.dig.length && frame.dig[i] !== 255) netDig.set(nid, frame.dig[i]);
        }
      }
      if (Array.isArray(topo.pins) && frame.pinI) {
        for (let i = 0; i < topo.pins.length; i++) {
          const [pid, pinId] = topo.pins[i];
          pinI.set(`${pid}.${pinId}`, frame.pinI[i]);
        }
      }
      if (Array.isArray(topo.parts) && frame.p) {
        for (let i = 0; i < topo.parts.length; i++) {
          partP.set(topo.parts[i], frame.p[i]);
        }
      }
    }

    if (livePowerEl) {
      const pVal = partP.get(livePowerEl.dataset.partId);
      livePowerEl.textContent = Number.isFinite(pVal) ? formatEng(pVal, 'W') : '—';
    }

    for (const target of livePinTargets) {
      const { partId, pinId, netId, dotEl, vEl, iEl, isDigital } = target;
      const v = netId ? netV.get(netId) : undefined;
      const d = netId ? netDig.get(netId) : undefined;
      const iVal = pinI.get(`${partId}.${pinId}`);

      if (dotEl) {
        if (d !== undefined && d !== 255) {
          dotEl.style.backgroundColor = d === 1 ? 'var(--v-teal, #2FD3C6)' : d === 0 ? 'var(--v-zero, #2B3A67)' : 'var(--warn, #F2C14E)';
        } else {
          dotEl.style.backgroundColor = voltageLightColor(v, theme);
        }
      }
      if (vEl) {
        if (isDigital && d !== undefined) {
          const labels = ['0', '1', 'X', 'Z'];
          vEl.textContent = Number.isFinite(v) ? `${labels[d] ?? d} (${formatEng(v, 'V')})` : (labels[d] ?? String(d));
        } else {
          vEl.textContent = Number.isFinite(v) ? formatEng(v, 'V') : '—';
        }
      }
      if (iEl) {
        iEl.textContent = Number.isFinite(iVal) ? formatEng(iVal, 'A') : '';
      }
    }

    if (liveWireTarget) {
      const { netId, vEl, dotEl } = liveWireTarget;
      const v = netId ? netV.get(netId) : undefined;
      const d = netId ? netDig.get(netId) : undefined;
      if (dotEl) dotEl.style.backgroundColor = voltageLightColor(v, theme);
      if (vEl) {
        const dTxt = d !== undefined ? ` · ${['0', '1', 'X', 'Z'][d] ?? d}` : '';
        vEl.textContent = (Number.isFinite(v) ? formatEng(v, 'V') : '—') + dTxt;
      }
    }
  }

  function render({ force = false } = {}) {
    const doc = docNow();
    const sel = store?.get?.('selection') || [];
    const theme = store?.get?.('theme') || 'night';
    const std = store?.get?.('symbols') || 'iec';
    const curLang = i18n.lang();
    const nextKey = `${curLang}|${theme}|${std}|${sel.join(',')}|${doc.parts?.length}|${doc.wires?.length}`;

    if (!force && nextKey === renderedKey && document.activeElement && root.contains(document.activeElement)) {
      updateLiveTelemetry();
      return;
    }
    renderedKey = nextKey;
    closeDropdownMenu();
    livePinTargets = [];
    livePowerEl = null;
    liveWireTarget = null;
    root.replaceChildren();

    const conn = getConnectivity(doc, app);

    // 1. Empty Selection -> Circuit overview & helpful summary
    if (sel.length === 0) {
      const scroll = document.createElement('div');
      scroll.className = 'barq-insp-scroll';

      const empty = document.createElement('div');
      empty.className = 'bq-empty';
      empty.style.padding = '18px 8px 12px';

      const fig = document.createElement('div');
      fig.className = 'bq-empty-figure';
      fig.appendChild(createIconEl('probe'));

      const title = document.createElement('div');
      title.className = 'bq-empty-title';
      title.textContent = i18n.t('inspector.empty.title');

      const desc = document.createElement('div');
      desc.className = 'bq-empty-desc';
      desc.textContent = i18n.t('inspector.empty.body');

      empty.append(fig, title, desc);

      // Stats grid
      const stats = document.createElement('div');
      stats.className = 'barq-stat-grid';
      const mkStat = (val, lbl) => {
        const card = document.createElement('div');
        card.className = 'barq-stat-card';
        const n = document.createElement('div');
        n.className = 'barq-stat-num';
        n.textContent = String(val);
        const l = document.createElement('div');
        l.className = 'barq-stat-lbl';
        l.textContent = lbl;
        card.append(n, l);
        return card;
      };
      stats.append(
        mkStat(doc.parts?.length ?? 0, i18n.t('inspector.stats.parts')),
        mkStat(doc.wires?.length ?? 0, i18n.t('inspector.stats.wires')),
        mkStat(conn.nets?.length ?? 0, i18n.t('inspector.stats.nets')),
      );

      scroll.append(empty, stats);

      // Friendly ground reminder if analog parts exist without GND
      const hasParts = (doc.parts?.length ?? 0) > 0;
      const hasGnd = (doc.parts ?? []).some((p) => p.type === 'GND');
      const hasAnalog = (doc.parts ?? []).some((p) => catalog.part?.(p.type)?.domain === 'analog');
      if (hasParts && hasAnalog && !hasGnd) {
        const warnCard = document.createElement('div');
        warnCard.className = 'bq-card';
        warnCard.style.borderColor = 'var(--warn, #F2C14E)';
        warnCard.style.fontSize = '12px';
        warnCard.textContent = curLang === 'ar'
          ? 'ملاحظة: الدارة التماثلية تحتاج إلى عنصر أرضي (GND) لتعريف المرجع 0 V.'
          : 'Tip: Analog circuits require a Ground (GND) reference node (0 V).';
        const addGndBtn = document.createElement('button');
        addGndBtn.type = 'button';
        addGndBtn.className = 'bq-btn bq-btn--sm bq-btn--outline';
        addGndBtn.style.marginTop = '8px';
        addGndBtn.textContent = curLang === 'ar' ? 'إضافة أرضي (G)' : 'Place Ground (G)';
        addGndBtn.addEventListener('click', () => store?.set?.('tool', 'place:GND'));
        warnCard.appendChild(document.createElement('br'));
        warnCard.appendChild(addGndBtn);
        scroll.appendChild(warnCard);
      }

      root.appendChild(scroll);
      return;
    }

    // 2. Multi-selection
    if (sel.length > 1) {
      const scroll = document.createElement('div');
      scroll.className = 'barq-insp-scroll';

      const head = document.createElement('div');
      head.className = 'barq-insp-sec-title';
      head.textContent = i18n.t('inspector.multi.title');

      const badge = document.createElement('div');
      badge.className = 'bq-badge bq-badge--brass';
      badge.textContent = i18n.t('inspector.multi.count', { count: sel.length });

      const actions = document.createElement('div');
      actions.className = 'barq-insp-actions';

      const mkBtn = (ico, lbl, fn, danger = false) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'bq-btn bq-btn--sm' + (danger ? ' bq-btn--danger' : '');
        b.append(createIconEl(ico), document.createTextNode(lbl));
        b.addEventListener('click', fn);
        return b;
      };
      actions.append(
        mkBtn('rotate', i18n.t('action.rotate'), () => app.editor?.rotateSelection?.()),
        mkBtn('mirror', i18n.t('action.mirror'), () => app.editor?.mirrorSelection?.()),
        mkBtn('copy', i18n.t('action.duplicate'), () => app.editor?.duplicateSelection?.()),
        mkBtn('delete', i18n.t('action.delete'), () => app.editor?.deleteSelection?.(), true),
      );

      scroll.append(head, badge, actions);
      root.appendChild(scroll);
      return;
    }

    const targetId = sel[0];
    const part = (doc.parts ?? []).find((p) => p.id === targetId);
    const wire = !part ? (doc.wires ?? []).find((w) => w.id === targetId) : null;

    // 3. Single Wire Inspector
    if (wire) {
      const netId = conn.wireNet?.[wire.id] || '—';
      const scroll = document.createElement('div');
      scroll.className = 'barq-insp-scroll';

      const hdr = document.createElement('div');
      hdr.className = 'barq-insp-head';
      const wrap = document.createElement('div');
      wrap.className = 'barq-insp-title-wrap';
      const idEl = document.createElement('div');
      idEl.className = 'barq-insp-id';
      idEl.textContent = `${wire.id} · ${netId}`;
      const nameEl = document.createElement('div');
      nameEl.className = 'barq-insp-name';
      nameEl.textContent = i18n.t('inspector.wire.title');
      wrap.append(idEl, nameEl);
      hdr.appendChild(wrap);

      const row = document.createElement('div');
      row.className = 'barq-pin-row';
      const dotEl = document.createElement('span');
      dotEl.className = 'barq-vdot';
      const meta = document.createElement('div');
      meta.className = 'barq-pin-meta';
      const mTitle = document.createElement('div');
      mTitle.className = 'barq-pin-name';
      mTitle.textContent = `${i18n.t('inspector.net')}: ${netId}`;
      const mSub = document.createElement('div');
      mSub.className = 'barq-pin-net';
      mSub.textContent = `${i18n.t('inspector.wire.vertices')}: ${wire.points?.length ?? 0}`;
      meta.append(mTitle, mSub);
      const vEl = document.createElement('div');
      vEl.className = 'barq-pin-vals';
      vEl.textContent = '—';
      row.append(dotEl, meta, vEl);
      liveWireTarget = { netId, dotEl, vEl };

      const actions = document.createElement('div');
      actions.className = 'barq-insp-actions';
      const lblBtn = document.createElement('button');
      lblBtn.type = 'button';
      lblBtn.className = 'bq-btn bq-btn--sm bq-btn--outline';
      lblBtn.textContent = i18n.t('inspector.wire.addLabel');
      lblBtn.addEventListener('click', () => {
        const pt = wire.points?.[0];
        if (!pt) return;
        const res = buildPlacePartOps(docNow(), catalog, 'LABEL', pt[0], pt[1], {
          params: { name: netId === '0' ? 'GND' : netId },
        });
        if (res?.op) {
          app.history?.apply?.(res.op);
          app.editor?.select?.([res.partId]);
        }
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'bq-btn bq-btn--sm bq-btn--danger';
      delBtn.append(createIconEl('delete'), document.createTextNode(i18n.t('action.delete')));
      delBtn.addEventListener('click', () => app.editor?.deleteSelection?.());

      actions.append(lblBtn, delBtn);
      scroll.append(row, actions);
      root.append(hdr, scroll);
      updateLiveTelemetry();
      return;
    }

    if (!part) return;
    const def = catalog.part?.(part.type);
    const eff = effectivePart(part);

    // 4. Single Part Inspector Header
    const head = document.createElement('div');
    head.className = 'barq-insp-head';

    const glyphBox = document.createElement('div');
    glyphBox.className = 'barq-insp-glyph-box';
    const glyphCanvas = document.createElement('canvas');
    const colors = resolveCanvasColors(theme, getComputedStyle(document.documentElement));
    renderPaletteGlyph(glyphCanvas, def, { standard: std, theme, colors, width: 42, height: 32 });
    glyphBox.appendChild(glyphCanvas);

    const titleWrap = document.createElement('div');
    titleWrap.className = 'barq-insp-title-wrap';
    const idRow = document.createElement('div');
    idRow.className = 'barq-insp-id-row';
    const idSpan = document.createElement('span');
    idSpan.className = 'barq-insp-id';
    idSpan.textContent = part.id;
    const typeBadge = document.createElement('span');
    typeBadge.className = 'bq-badge bq-badge--brass';
    typeBadge.style.fontFamily = 'var(--font-mono, monospace)';
    typeBadge.textContent = part.type;
    idRow.append(idSpan, typeBadge);

    const nameEl = document.createElement('div');
    nameEl.className = 'barq-insp-name';
    nameEl.textContent = i18n.pick(def?.name) || part.type;

    const altLang = curLang === 'ar' ? 'en' : 'ar';
    const subEl = document.createElement('div');
    subEl.className = 'barq-insp-subname';
    subEl.textContent = def?.name?.[altLang] || '';

    titleWrap.append(idRow, nameEl, subEl);
    head.append(glyphBox, titleWrap);

    const scroll = document.createElement('div');
    scroll.className = 'barq-insp-scroll';

    // Over-rating warning card if sim reported a fault on this part
    const faultOver = latestFrame?.display?.[part.id]?.over;
    if (faultOver) {
      const faultBox = document.createElement('div');
      faultBox.className = 'barq-insp-fault';
      faultBox.textContent = `${i18n.t('inspector.overFault')}: ${i18n.pick(faultOver.msg) || faultOver.code || ''}`;
      scroll.appendChild(faultBox);
    }

    // Description (bilingual)
    const descObj = PART_DESCRIPTIONS[part.type];
    if (descObj) {
      const descP = document.createElement('div');
      descP.style.fontSize = '12px';
      descP.style.color = 'var(--ink-2)';
      descP.style.lineHeight = '1.5';
      descP.textContent = i18n.pick(descObj);
      scroll.appendChild(descP);
    }

    // Placement / Transform controls
    const transSec = document.createElement('div');
    transSec.className = 'barq-insp-section';
    const transTitle = document.createElement('div');
    transTitle.className = 'barq-insp-sec-title';
    const posMono = document.createElement('span');
    posMono.className = 'barq-insp-sec-val';
    posMono.textContent = `(${part.x}, ${part.y}) · ${part.rot || 0}°`;
    transTitle.append(document.createTextNode(i18n.t('inspector.transform')), posMono);

    const actions = document.createElement('div');
    actions.className = 'barq-insp-actions';
    const rotBtn = document.createElement('button');
    rotBtn.type = 'button';
    rotBtn.className = 'bq-btn bq-btn--sm';
    rotBtn.append(createIconEl('rotate'), document.createTextNode(i18n.t('action.rotate')));
    rotBtn.addEventListener('click', () => {
      const op = buildRotateOps(docNow(), catalog, [part.id], 90);
      if (op) app.history?.apply?.(op);
    });

    const mirBtn = document.createElement('button');
    mirBtn.type = 'button';
    mirBtn.className = 'bq-btn bq-btn--sm' + (part.mirror ? ' is-active' : '');
    mirBtn.append(createIconEl('mirror'), document.createTextNode(i18n.t('action.mirror')));
    mirBtn.addEventListener('click', () => {
      const op = buildMirrorOps(docNow(), catalog, [part.id]);
      if (op) app.history?.apply?.(op);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'bq-btn bq-btn--sm bq-btn--danger';
    delBtn.append(createIconEl('delete'));
    delBtn.setAttribute('aria-label', i18n.t('action.delete'));
    delBtn.addEventListener('click', () => {
      const op = buildDeleteOps(docNow(), [part.id]);
      if (op) {
        app.history?.apply?.(op);
        app.editor?.select?.([]);
      }
    });

    actions.append(rotBtn, mirBtn, delBtn);
    transSec.append(transTitle, actions);
    scroll.appendChild(transSec);

    // Parameters Section
    if ((def?.params?.length ?? 0) > 0) {
      const paramSec = document.createElement('div');
      paramSec.className = 'barq-insp-section';
      const pHdr = document.createElement('div');
      pHdr.className = 'barq-insp-sec-title';
      pHdr.textContent = i18n.t('inspector.params');
      paramSec.appendChild(pHdr);

      for (const spec of def.params) {
        const field = document.createElement('div');
        field.className = 'bq-field';
        const curVal = eff.params?.[spec.key] ?? spec.default;

        const lblRow = document.createElement('div');
        lblRow.className = 'barq-param-label-row';
        const lblText = document.createElement('span');
        lblText.textContent = i18n.pick(spec.label) || spec.key;
        if (spec.kind === 'number') {
          lblText.className = 'barq-param-scrub-lbl';
          lblText.title = i18n.t('inspector.scrubHint');
        }
        lblRow.appendChild(lblText);

        if (spec.live) {
          const liveBadge = document.createElement('span');
          liveBadge.className = 'bq-badge bq-badge--ok';
          liveBadge.style.blockSize = '17px';
          liveBadge.style.fontSize = '10px';
          liveBadge.textContent = i18n.t('inspector.liveBadge');
          lblRow.appendChild(liveBadge);
        }
        field.appendChild(lblRow);

        if (spec.kind === 'number') {
          const wrap = document.createElement('div');
          wrap.className = 'bq-unit-input';
          const input = document.createElement('input');
          input.type = 'text';
          input.dataset.paramKey = spec.key;
          input.value = formatEng(Number(curVal), '');
          input.setAttribute('aria-label', i18n.pick(spec.label) || spec.key);

          const suffix = document.createElement('span');
          suffix.className = 'bq-unit-suffix bq-scrub-handle';
          suffix.textContent = spec.unit || '×';
          suffix.title = i18n.t('inspector.scrubHint');

          const errEl = document.createElement('div');
          errEl.className = 'barq-validation-msg';
          errEl.hidden = true;

          const validateAndApply = () => {
            const parsed = parseAndValidateParam(spec, input.value);
            if (!parsed.ok) {
              wrap.classList.add('is-invalid');
              errEl.hidden = false;
              errEl.textContent = i18n.t(parsed.errorKey, parsed.vars);
              return false;
            }
            wrap.classList.remove('is-invalid');
            errEl.hidden = true;
            input.value = formatEng(parsed.value, '');
            const prev = effectivePart(part).params?.[spec.key];
            if (parsed.value !== prev) {
              commitParam(part.id, spec, parsed.value);
            }
            return true;
          };

          input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              validateAndApply();
              input.blur();
            } else if (e.key === 'Escape') {
              input.value = formatEng(Number(effectivePart(part).params?.[spec.key] ?? spec.default), '');
              wrap.classList.remove('is-invalid');
              errEl.hidden = true;
              input.blur();
            }
          });
          input.addEventListener('blur', validateAndApply);

          attachScrubBehavior(lblText, input, part, spec, suffix);
          attachScrubBehavior(suffix, input, part, spec, suffix);

          wrap.append(input, suffix);
          field.append(wrap, errEl);
        } else if (spec.kind === 'enum' || spec.kind === 'model') {
          const dropdown = createCustomDropdown(spec.options || [], curVal, (chosen) => {
            const parsed = parseAndValidateParam(spec, chosen);
            if (parsed.ok) commitParam(part.id, spec, parsed.value);
          });
          dropdown.dataset.paramKey = spec.key;
          dropdown.setAttribute('aria-label', i18n.pick(spec.label) || spec.key);
          field.appendChild(dropdown);
        } else if (spec.kind === 'bool') {
          const toggle = document.createElement('label');
          toggle.className = 'bq-toggle';
          const chk = document.createElement('input');
          chk.type = 'checkbox';
          chk.dataset.paramKey = spec.key;
          chk.checked = Boolean(curVal);
          const track = document.createElement('span');
          track.className = 'bq-toggle-track';
          const txt = document.createElement('span');
          txt.textContent = chk.checked ? i18n.t('announce.on') : i18n.t('announce.off');
          chk.addEventListener('change', () => {
            txt.textContent = chk.checked ? i18n.t('announce.on') : i18n.t('announce.off');
            commitParam(part.id, spec, chk.checked);
          });
          toggle.append(chk, track, txt);
          field.appendChild(toggle);
        } else {
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'bq-input bq-input--sm';
          input.style.fontFamily = 'var(--font-mono, monospace)';
          input.value = Array.isArray(curVal) ? JSON.stringify(curVal) : String(curVal ?? '');
          const errEl = document.createElement('div');
          errEl.className = 'barq-validation-msg';
          errEl.hidden = true;

          const applyStr = () => {
            const parsed = parseAndValidateParam(spec, input.value);
            if (!parsed.ok) {
              errEl.hidden = false;
              errEl.textContent = i18n.t(parsed.errorKey, parsed.vars);
              return;
            }
            errEl.hidden = true;
            commitParam(part.id, spec, parsed.value);
          };
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { applyStr(); input.blur(); } });
          input.addEventListener('blur', applyStr);
          field.append(input, errEl);
        }

        paramSec.appendChild(field);
      }
      scroll.appendChild(paramSec);
    }

    // Pins & Live Telemetry Section
    if ((def?.pins?.length ?? 0) > 0) {
      const pinSec = document.createElement('div');
      pinSec.className = 'barq-insp-section';

      const pinHdr = document.createElement('div');
      pinHdr.className = 'barq-insp-sec-title';
      const pTitle = document.createElement('span');
      pTitle.textContent = i18n.t('inspector.pins');
      const pwrBadge = document.createElement('span');
      pwrBadge.className = 'barq-insp-sec-val';
      pwrBadge.dataset.partId = part.id;
      pwrBadge.textContent = '—';
      livePowerEl = pwrBadge;
      pinHdr.append(pTitle, pwrBadge);

      const listEl = document.createElement('div');
      listEl.className = 'barq-pin-list';

      for (const pin of def.pins) {
        const netId = conn.pinNet?.[`${part.id}.${pin.id}`];
        const row = document.createElement('div');
        row.className = 'barq-pin-row';

        const dotEl = document.createElement('span');
        dotEl.className = 'barq-vdot';

        const meta = document.createElement('div');
        meta.className = 'barq-pin-meta';
        const pName = document.createElement('div');
        pName.className = 'barq-pin-name';
        const pinLocalized = i18n.pick(pin.name) || '';
        pName.textContent = (!pinLocalized || pinLocalized.toLowerCase() === pin.id.toLowerCase())
          ? pin.id
          : `${pin.id} · ${pinLocalized}`;
        const pNet = document.createElement('div');
        pNet.className = 'barq-pin-net';
        pNet.textContent = netId ? `Net ${netId}` : 'NC';
        meta.append(pName, pNet);

        const vals = document.createElement('div');
        vals.className = 'barq-pin-vals';
        const vEl = document.createElement('span');
        vEl.textContent = '—';
        const iEl = document.createElement('span');
        iEl.style.color = 'var(--ink-2)';
        vals.append(vEl, iEl);

        row.append(dotEl, meta, vals);
        listEl.appendChild(row);
        livePinTargets.push({
          partId: part.id,
          pinId: pin.id,
          netId,
          dotEl,
          vEl,
          iEl,
          isDigital: Boolean(pin.digital),
        });
      }

      pinSec.append(pinHdr, listEl);
      scroll.appendChild(pinSec);
    }

    root.append(head, scroll);
    updateLiveTelemetry();
  }

  const unsubs = [];
  if (store?.sub) {
    unsubs.push(store.sub('selection', () => render({ force: true })));
    unsubs.push(store.sub('symbols', () => render({ force: true })));
    unsubs.push(store.sub('theme', () => render({ force: true })));
  }
  if (bus?.on) {
    unsubs.push(bus.on('doc:changed', () => render({ force: true })));
    unsubs.push(bus.on('doc:loaded', () => render({ force: true })));
    unsubs.push(bus.on('lang:changed', () => render({ force: true })));
    unsubs.push(bus.on('theme:changed', () => render({ force: true })));
    unsubs.push(bus.on('sim:topology', (topo) => {
      currentTopology = topo;
      updateLiveTelemetry();
    }));
    unsubs.push(bus.on('sim:frame', (frame) => {
      latestFrame = frame;
      updateLiveTelemetry();
    }));
  }
  if (app.i18n?.on) {
    unsubs.push(app.i18n.on(() => render({ force: true })));
  }

  render({ force: true });

  const api = {
    focus() {
      const firstInput = root.querySelector('input, button');
      firstInput?.focus?.();
    },
    syncLiveValues(partId) {
      const sel = store?.get?.('selection') || [];
      if (sel.length !== 1 || (partId && sel[0] !== partId)) return;
      const part = (docNow().parts ?? []).find((p) => p.id === sel[0]);
      if (!part) return;
      const eff = effectivePart(part);
      const def = catalog.part?.(part.type);
      for (const spec of def?.params ?? []) {
        const val = eff.params?.[spec.key] ?? spec.default;
        const ctrl = root.querySelector(`[data-param-key="${spec.key}"]`);
        if (!ctrl || document.activeElement === ctrl) continue;
        if (spec.kind === 'number') {
          ctrl.value = formatEng(Number(val), '');
        } else if (spec.kind === 'bool') {
          ctrl.checked = Boolean(val);
          const lbl = ctrl.closest('label')?.querySelector('span:last-child');
          if (lbl) lbl.textContent = ctrl.checked ? i18n.t('announce.on') : i18n.t('announce.off');
        } else if (spec.kind === 'enum' || spec.kind === 'model') {
          const span = ctrl.querySelector('span');
          if (span) span.textContent = String(val);
        }
      }
    },
    refresh() {
      render({ force: true });
    },
    destroy() {
      closeDropdownMenu();
      for (const off of unsubs) off?.();
      mountedMap.delete(el);
    },
  };
  mountedMap.set(el, api);
  return api;
}
