/**
 * Behavioral 555 Timer IC (NE555 / LM555) (CONTRACT §8.2).
 * Pure ES module — zero DOM dependencies.
 *
 * Pins: ['gnd', 'trig', 'out', 'reset', 'ctrl', 'thr', 'dis', 'vcc']
 * Internal blocks:
 *  - 3x 5 kΩ reference divider (vcc - 5k - ctrl - 10k - gnd; lower ref = 0.5*(ctrl+gnd))
 *  - Threshold (> ctrl) & Trigger (< 0.5*(ctrl+gnd)) comparators + active-LOW Reset
 *  - SR latch (trigger dominant over threshold; reset overrides all)
 *  - Push-pull output stage (out) & open-collector discharge transistor (dis)
 */

const R_DIV = 5000;
const G_IN = 1e-9;          // 1 GΩ input impedance on trig/thr (supports MΩ timing networks)
const G_RST_PULLUP = 1e-5;  // 100 kΩ weak pull-up on reset
const G_OUT_ON = 0.1;       // 10 Ω output stage Ron
const G_DIS_ON = 0.2;       // 5 Ω discharge transistor Ron
const G_OFF = 1e-9;         // 1 GΩ off state
const EDGE_TR = 50e-9;      // 50 ns smooth switching ramp

function smoothStep(u) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return u * u * (3 - 2 * u);
}

function interpLogG(g0, g1, u) {
  return Math.exp(Math.log(g0) + u * (Math.log(g1) - Math.log(g0)));
}

function stampConductance(s, a, b, g) {
  if (g === 0) return;
  s.G(a, a, g);
  s.G(a, b, -g);
  s.G(b, a, -g);
  s.G(b, b, g);
}

function stampConductanceAC(s, a, b, g) {
  if (g === 0) return;
  s.Gc(a, a, g, 0);
  s.Gc(a, b, -g, 0);
  s.Gc(b, a, -g, 0);
  s.Gc(b, b, g, 0);
}

function evalLatch(el, s) {
  const [gnd, trig, , reset, ctrl, thr, , vcc] = el.n;
  const vGnd = s.x(gnd);
  const vVcc = s.x(vcc);
  const vSup = vVcc - vGnd;
  if (vSup <= 1.2) return 0;

  const vCtrl = s.x(ctrl);
  const vThrRef = vCtrl;
  const vTrigRef = 0.5 * (vCtrl + vGnd);
  const vTrig = s.x(trig);
  const vThr = s.x(thr);
  const vRst = s.x(reset);

  if (vRst - vGnd < 0.7) return 0;
  if (vTrig < vTrigRef) return 1;
  if (vThr > vThrRef) return 0;
  return el._Q ?? 0;
}

export const TIMER555 = {
  type: 'TIMER555',
  pins: ['gnd', 'trig', 'out', 'reset', 'ctrl', 'thr', 'dis', 'vcc'],
  nonlinear: true,
  branches: 0,
  states: 0,
  setup(el, c) {
    el.n = el.nodes.map(c.node);
    el._Q = 0;
    el._alpha = 0;
    el._alphaStart = 0;
    el._tEdge = 0;
  },
  load(el, s) {
    const [gnd, trig, out, reset, ctrl, thr, dis, vcc] = el.n;

    // 5k / 10k internal voltage divider (2/3 Vcc at ctrl; 1/3 Vcc = midpoint ctrl..gnd)
    const gDivTop = 1 / R_DIV;
    const gDivBot = 1 / (2 * R_DIV);
    stampConductance(s, vcc, ctrl, gDivTop);
    stampConductance(s, ctrl, gnd, gDivBot);

    // High-Z comparator input loads & weak reset pull-up
    stampConductance(s, trig, gnd, G_IN);
    stampConductance(s, thr, gnd, G_IN);
    stampConductance(s, reset, vcc, G_RST_PULLUP);

    let alpha;
    if (s.mode !== 'tran' || (s.first && (s.t ?? 0) === 0)) {
      // Hold Q = 0 during DC OP / initial t=0 solve so astable oscillators settle with C discharged
      el._Q = 0;
      el._alpha = 0;
      el._alphaStart = 0;
      el._tEdge = 0;
      alpha = 0;
    } else {
      const q = el._Q ?? 0;
      const dtElapsed = Math.max(0, (s.t ?? 0) - (el._tEdge ?? 0));
      const u = smoothStep(dtElapsed / EDGE_TR);
      alpha = (el._alphaStart ?? q) + (q - (el._alphaStart ?? q)) * u;
    }
    el._alphaTrial = alpha;

    const gOutHi = interpLogG(G_OFF, G_OUT_ON, alpha);
    const gOutLo = interpLogG(G_OUT_ON, G_OFF, alpha);
    const gDis = interpLogG(G_DIS_ON, G_OFF, alpha);

    el._gOutHi = gOutHi;
    el._gOutLo = gOutLo;
    el._gDis = gDis;

    stampConductance(s, vcc, out, gOutHi);
    stampConductance(s, out, gnd, gOutLo);
    stampConductance(s, dis, gnd, gDis);
  },
  accept(el, s) {
    if (el._alphaTrial !== undefined) el._alpha = el._alphaTrial;
    const nextQ = evalLatch(el, s);
    if (nextQ !== el._Q) {
      el._alphaStart = el._alpha ?? el._Q;
      el._Q = nextQ;
      el._tEdge = s.t ?? 0;
    }
  },
  ac(el, s) {
    const [gnd, trig, out, reset, ctrl, thr, dis, vcc] = el.n;
    stampConductanceAC(s, vcc, ctrl, 1 / R_DIV);
    stampConductanceAC(s, ctrl, gnd, 1 / (2 * R_DIV));
    stampConductanceAC(s, trig, gnd, G_IN);
    stampConductanceAC(s, thr, gnd, G_IN);
    stampConductanceAC(s, reset, vcc, G_RST_PULLUP);
    stampConductanceAC(s, vcc, out, el._gOutHi ?? G_OFF);
    stampConductanceAC(s, out, gnd, el._gOutLo ?? G_OUT_ON);
    stampConductanceAC(s, dis, gnd, el._gDis ?? G_DIS_ON);
  },
  probe(el, s) {
    const [gnd, trig, out, reset, ctrl, thr, dis, vcc] = el.n;
    const vGnd = s.x(gnd);
    const vTrig = s.x(trig);
    const vOut = s.x(out);
    const vRst = s.x(reset);
    const vCtrl = s.x(ctrl);
    const vThr = s.x(thr);
    const vDis = s.x(dis);
    const vVcc = s.x(vcc);

    const iTop = (vVcc - vCtrl) / R_DIV;
    const iBot = (vCtrl - vGnd) / (2 * R_DIV);
    const iTrig = (vTrig - vGnd) * G_IN;
    const iThr = (vThr - vGnd) * G_IN;
    const iRst = (vRst - vVcc) * G_RST_PULLUP;
    const iHi = (vVcc - vOut) * (el._gOutHi ?? G_OFF);
    const iLo = (vOut - vGnd) * (el._gOutLo ?? G_OUT_ON);
    const iDis = (vDis - vGnd) * (el._gDis ?? G_DIS_ON);

    const pinVcc = iTop - iRst + iHi;
    const pinCtrl = iBot - iTop;
    const pinOut = iLo - iHi;
    const pinDis = iDis;
    const pinGnd = -(iBot + iTrig + iThr + iLo + iDis);
    // KCL sum: pinGnd + iTrig + pinOut + iRst + pinCtrl + iThr + pinDis + pinVcc === 0
    const p = (
      vGnd * pinGnd +
      vTrig * iTrig +
      vOut * pinOut +
      vRst * iRst +
      vCtrl * pinCtrl +
      vThr * iThr +
      vDis * pinDis +
      vVcc * pinVcc
    );

    return {
      i: [pinGnd, iTrig, pinOut, iRst, pinCtrl, iThr, pinDis, pinVcc],
      p,
      q: el._Q ?? 0,
    };
  },
};
