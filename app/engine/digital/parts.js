/**
 * Digital part behaviour definitions and pin specifications.
 * Covers every digital part in CONTRACT §3 plus extended digital library parts.
 */
import {
  ZERO, ONE, X, Z,
  parseLogic, toChar, not4, buf4, tristate4,
  and4, nand4, or4, nor4, xor4, xnor4,
} from './values.js';

const INPUT_LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

// 7-segment patterns [a, b, c, d, e, f, g] for digits 0..F (active high)
const SEG7_TABLE = [
  [1, 1, 1, 1, 1, 1, 0], // 0
  [0, 1, 1, 0, 0, 0, 0], // 1
  [1, 1, 0, 1, 1, 0, 1], // 2
  [1, 1, 1, 1, 0, 0, 1], // 3
  [0, 1, 1, 0, 0, 1, 1], // 4
  [1, 0, 1, 1, 0, 1, 1], // 5
  [1, 0, 1, 1, 1, 1, 1], // 6
  [1, 1, 1, 0, 0, 0, 0], // 7
  [1, 1, 1, 1, 1, 1, 1], // 8
  [1, 1, 1, 1, 0, 1, 1], // 9
  [1, 1, 1, 0, 1, 1, 1], // A
  [0, 0, 1, 1, 1, 1, 1], // b
  [1, 0, 0, 1, 1, 1, 0], // C
  [0, 1, 1, 1, 1, 0, 1], // d
  [1, 0, 0, 1, 1, 1, 1], // E
  [1, 0, 0, 0, 1, 1, 1], // F
];

const SEG7_MASK_TO_HEX = new Map([
  [0b0111111, '0'], [0b0000110, '1'], [0b1011011, '2'], [0b1001111, '3'],
  [0b1100110, '4'], [0b1101101, '5'], [0b1111101, '6'], [0b0000111, '7'],
  [0b1111111, '8'], [0b1101111, '9'], [0b1110111, 'A'], [0b1111100, 'b'],
  [0b0111001, 'C'], [0b1011110, 'd'], [0b1111001, 'E'], [0b1110001, 'F'],
]);

/**
 * Exact pin specifications for every digital part type.
 * Optional inputs carry a default value used when left unconnected.
 */
export const PIN_SPECS = Object.freeze({
  AND:      { inputs: ['a', 'b'], optionalInputs: ['c', 'd', 'e', 'f', 'g', 'h'], outputs: ['y'], variadicInputs: true },
  OR:       { inputs: ['a', 'b'], optionalInputs: ['c', 'd', 'e', 'f', 'g', 'h'], outputs: ['y'], variadicInputs: true },
  NAND:     { inputs: ['a', 'b'], optionalInputs: ['c', 'd', 'e', 'f', 'g', 'h'], outputs: ['y'], variadicInputs: true },
  NOR:      { inputs: ['a', 'b'], optionalInputs: ['c', 'd', 'e', 'f', 'g', 'h'], outputs: ['y'], variadicInputs: true },
  XOR:      { inputs: ['a', 'b'], optionalInputs: ['c', 'd', 'e', 'f', 'g', 'h'], outputs: ['y'], variadicInputs: true },
  XNOR:     { inputs: ['a', 'b'], optionalInputs: ['c', 'd', 'e', 'f', 'g', 'h'], outputs: ['y'], variadicInputs: true },
  NOT:      { inputs: ['a'], outputs: ['y'] },
  BUF:      { inputs: ['a'], outputs: ['y'] },
  TRIBUF:   { inputs: ['a', 'en'], outputs: ['y'] },
  DFF:      { inputs: ['d', 'clk'], optionalInputs: ['set', 'rst'], defaults: { set: ZERO, rst: ZERO }, outputs: ['q', 'qn'] },
  JKFF:     { inputs: ['j', 'k', 'clk'], optionalInputs: ['set', 'rst'], defaults: { set: ZERO, rst: ZERO }, outputs: ['q', 'qn'] },
  TFF:      { inputs: ['t', 'clk'], optionalInputs: ['set', 'rst'], defaults: { set: ZERO, rst: ZERO }, outputs: ['q', 'qn'] },
  SRLATCH:  { inputs: ['s', 'r'], outputs: ['q', 'qn'] },
  CLOCK:    { inputs: [], outputs: ['y'] },
  LOGICIN:  { inputs: [], outputs: ['y'] },
  LOGICOUT: { inputs: ['a'], outputs: [] },
  SEG7:     { inputs: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], outputs: [] },
  BCD7SEG:  { inputs: ['d0', 'd1', 'd2', 'd3'], optionalInputs: ['lt', 'bi'], defaults: { lt: ZERO, bi: ZERO }, outputs: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
  COUNTER4: { inputs: ['clk'], optionalInputs: ['rst'], defaults: { rst: ZERO }, outputs: ['q0', 'q1', 'q2', 'q3'] },
  SHIFT8:   { inputs: ['sin', 'clk'], optionalInputs: ['rst'], defaults: { rst: ZERO }, outputs: ['q0', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'] },
  MUX2:     { inputs: ['d0', 'd1', 's'], outputs: ['y'] },
  MUX4:     { inputs: ['d0', 'd1', 'd2', 'd3', 's0', 's1'], outputs: ['y'] },
  DEC2TO4:  { inputs: ['a0', 'a1'], optionalInputs: ['en'], defaults: { en: ONE }, outputs: ['y0', 'y1', 'y2', 'y3'] },
  ADDER4:   { inputs: ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3'], optionalInputs: ['cin'], defaults: { cin: ZERO }, outputs: ['s0', 's1', 's2', 's3', 'cout'] },
  COMP4:    { inputs: ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3'], outputs: ['gt', 'eq', 'lt'] },
  REG4:     { inputs: ['d0', 'd1', 'd2', 'd3', 'clk'], optionalInputs: ['en', 'rst'], defaults: { en: ONE, rst: ZERO }, outputs: ['q0', 'q1', 'q2', 'q3'] },
});

function makeMultiGate(fn) {
  return {
    init(ctx) {
      ctx.state = new Uint8Array(Math.max(8, ctx.inCount));
    },
    eval(ctx) {
      const n = ctx.inCount;
      const buf = ctx.state;
      for (let i = 0; i < n; i++) buf[i] = ctx.readIn(i);
      ctx.drive(0, fn(buf, n));
    },
  };
}

/**
 * Shared async set/reset evaluation helper for edge-triggered flip-flops.
 * Returns true if async set/reset dominated (state already updated), false if clocked logic should run.
 */
function handleAsyncSetReset(ctx, setIdx, rstIdx) {
  const s = ctx.state;
  const setWired = ctx.inSigs[setIdx] >= 0;
  const rstWired = ctx.inSigs[rstIdx] >= 0;
  const rawSet = setWired ? ctx.readIn(setIdx) : ZERO;
  const rawRst = rstWired ? ctx.readIn(rstIdx) : ZERO;
  const setVal = !setWired ? ZERO : (ctx.params.activeLowSet ? not4(rawSet) : buf4(rawSet));
  const rstVal = !rstWired ? ZERO : (ctx.params.activeLowRst ? not4(rawRst) : buf4(rawRst));

  if (setVal === ONE && rstVal === ONE) {
    s.q = X;
    s.qn = X;
    return true;
  }
  if (rstVal === ONE) {
    s.q = ZERO;
    s.qn = ONE;
    return true;
  }
  if (setVal === ONE) {
    s.q = ONE;
    s.qn = ZERO;
    return true;
  }
  if (rstVal === X || setVal === X) {
    if (rstVal === X && setVal === ZERO) {
      if (s.q !== ZERO) {
        s.q = X;
        s.qn = X;
      }
      return true;
    }
    if (setVal === X && rstVal === ZERO) {
      if (s.q !== ONE) {
        s.q = X;
        s.qn = X;
      }
      return true;
    }
    s.q = X;
    s.qn = X;
    return true;
  }
  return false;
}

function initFlipFlop(ctx, clkIdx) {
  const initQ = parseLogic(ctx.params.init ?? ZERO);
  const q = initQ === ZERO || initQ === ONE ? initQ : X;
  ctx.state = {
    q,
    qn: not4(q),
    prevClk: ctx.readIn(clkIdx),
    prevData: X,
    lastDataTime: -Infinity,
  };
  ctx.initDrive(0, ctx.state.q);
  ctx.initDrive(1, ctx.state.qn);
}

function scheduleClockEdge(ctx, t) {
  const f = Number(ctx.params.f ?? 1000);
  const dutyRaw = Number(ctx.params.duty ?? 0.5);
  if (!(f > 0) || !Number.isFinite(f)) return;
  const period = 1 / f;
  const duty = Math.max(0, Math.min(1, Number.isFinite(dutyRaw) ? dutyRaw : 0.5));
  if (duty <= 0) {
    if (ctx.state.level !== ZERO) {
      ctx.state.level = ZERO;
      ctx.drive(0, ZERO, 0);
    }
    return;
  }
  if (duty >= 1) {
    if (ctx.state.level !== ONE) {
      ctx.state.level = ONE;
      ctx.drive(0, ONE, 0);
    }
    return;
  }
  const nextVal = ctx.state.level === ZERO ? ONE : ZERO;
  const dt = nextVal === ONE ? period * (1 - duty) : period * duty;
  ctx.scheduleSelf(t + dt, nextVal);
}

/**
 * Resolve input bit vector of length `len` starting at `offset` into integer if all bits are 0/1, else -1.
 */
function readKnownBus(ctx, offset, len) {
  let val = 0;
  for (let i = 0; i < len; i++) {
    const b = ctx.readIn(offset + i);
    if (b !== ZERO && b !== ONE) return -1;
    val |= (b << i);
  }
  return val;
}

export const parts = {
  AND:  makeMultiGate(and4),
  OR:   makeMultiGate(or4),
  NAND: makeMultiGate(nand4),
  NOR:  makeMultiGate(nor4),
  XOR:  makeMultiGate(xor4),
  XNOR: makeMultiGate(xnor4),

  NOT: {
    eval(ctx) {
      ctx.drive(0, not4(ctx.readIn(0)));
    },
  },

  BUF: {
    eval(ctx) {
      ctx.drive(0, buf4(ctx.readIn(0)));
    },
  },

  TRIBUF: {
    eval(ctx) {
      const a = ctx.readIn(0);
      const en = ctx.readIn(1);
      ctx.drive(0, tristate4(a, en, Boolean(ctx.params.activeLow)));
    },
  },

  DFF: {
    init(ctx) {
      initFlipFlop(ctx, 1);
      ctx.state.prevData = ctx.readIn(0);
      ctx.state.lastClkRise = -Infinity;
    },
    sync(ctx) {
      ctx.state.prevClk = ctx.readIn(1);
      ctx.state.prevData = ctx.readIn(0);
      ctx.state.lastDataTime = -Infinity;
      ctx.state.lastClkRise = -Infinity;
    },
    eval(ctx, t) {
      const s = ctx.state;
      const d = ctx.readIn(0);
      const clk = ctx.readIn(1);
      const dataChanged = d !== s.prevData;
      if (dataChanged) {
        s.prevData = d;
        s.lastDataTime = t;
      }

      if (!handleAsyncSetReset(ctx, 2, 3)) {
        const thold = Number(ctx.params.thold ?? 0);
        const isRisingEdge = s.prevClk === ZERO && clk === ONE;
        if (dataChanged && !isRisingEdge && thold > 0 && s.lastClkRise > -Infinity && (t - s.lastClkRise) < thold - 1e-15) {
          s.q = X;
          s.qn = X;
          ctx.recordSetupViolation(t);
        } else if (isRisingEdge) {
          s.lastClkRise = t;
          const tsetup = Number(ctx.params.tsetup ?? 0);
          if (tsetup > 0 && s.lastDataTime > -Infinity && (t - s.lastDataTime) < tsetup - 1e-15) {
            s.q = X;
            s.qn = X;
            ctx.recordSetupViolation(t);
          } else {
            s.q = buf4(d);
            s.qn = not4(s.q);
          }
        } else if ((s.prevClk === ZERO && clk !== ZERO) || ((s.prevClk === X || s.prevClk === Z) && clk === ONE)) {
          if (buf4(d) !== s.q) {
            s.q = X;
            s.qn = X;
          }
        }
      }
      s.prevClk = clk;
      ctx.drive(0, s.q);
      ctx.drive(1, s.qn);
    },
  },

  JKFF: {
    init(ctx) {
      initFlipFlop(ctx, 2);
    },
    sync(ctx) {
      ctx.state.prevClk = ctx.readIn(2);
    },
    eval(ctx) {
      const s = ctx.state;
      const j = ctx.readIn(0);
      const k = ctx.readIn(1);
      const clk = ctx.readIn(2);

      if (!handleAsyncSetReset(ctx, 3, 4)) {
        if (s.prevClk === ZERO && clk === ONE) {
          if (j === ZERO && k === ZERO) {
            // hold
          } else if (j === ZERO && k === ONE) {
            s.q = ZERO;
          } else if (j === ONE && k === ZERO) {
            s.q = ONE;
          } else if (j === ONE && k === ONE) {
            s.q = not4(s.q);
          } else if (j === ZERO && s.q === ZERO) {
            s.q = ZERO;
          } else if (k === ZERO && s.q === ONE) {
            s.q = ONE;
          } else {
            s.q = X;
          }
          s.qn = not4(s.q);
        } else if ((s.prevClk === ZERO && clk !== ZERO) || ((s.prevClk === X || s.prevClk === Z) && clk === ONE)) {
          const holds = (j === ZERO && k === ZERO) || (j === ZERO && s.q === ZERO) || (k === ZERO && s.q === ONE);
          if (!holds) {
            s.q = X;
            s.qn = X;
          }
        }
      }
      s.prevClk = clk;
      ctx.drive(0, s.q);
      ctx.drive(1, s.qn);
    },
  },

  TFF: {
    init(ctx) {
      initFlipFlop(ctx, 1);
    },
    sync(ctx) {
      ctx.state.prevClk = ctx.readIn(1);
    },
    eval(ctx) {
      const s = ctx.state;
      const tIn = ctx.readIn(0);
      const clk = ctx.readIn(1);

      if (!handleAsyncSetReset(ctx, 2, 3)) {
        if (s.prevClk === ZERO && clk === ONE) {
          if (tIn === ZERO) {
            // hold
          } else if (tIn === ONE) {
            s.q = not4(s.q);
          } else {
            s.q = X;
          }
          s.qn = not4(s.q);
        } else if ((s.prevClk === ZERO && clk !== ZERO) || ((s.prevClk === X || s.prevClk === Z) && clk === ONE)) {
          if (tIn !== ZERO) {
            s.q = X;
            s.qn = X;
          }
        }
      }
      s.prevClk = clk;
      ctx.drive(0, s.q);
      ctx.drive(1, s.qn);
    },
  },

  SRLATCH: {
    init(ctx) {
      const initQ = parseLogic(ctx.params.init ?? ZERO);
      const q = initQ === ZERO || initQ === ONE ? initQ : X;
      ctx.state = { q, qn: not4(q) };
      ctx.initDrive(0, ctx.state.q);
      ctx.initDrive(1, ctx.state.qn);
    },
    eval(ctx) {
      const st = ctx.state;
      const s = ctx.readIn(0);
      const r = ctx.readIn(1);
      if (s === ONE && r === ONE) {
        st.q = X;
        st.qn = X;
      } else if (s === ONE && r === ZERO) {
        st.q = ONE;
        st.qn = ZERO;
      } else if (s === ZERO && r === ONE) {
        st.q = ZERO;
        st.qn = ONE;
      } else if (s === ZERO && r === ZERO) {
        // hold
      } else if (r === ZERO && st.q === ONE) {
        st.q = ONE;
        st.qn = ZERO;
      } else if (s === ZERO && st.q === ZERO) {
        st.q = ZERO;
        st.qn = ONE;
      } else {
        st.q = X;
        st.qn = X;
      }
      ctx.drive(0, st.q);
      ctx.drive(1, st.qn);
    },
  },

  CLOCK: {
    init(ctx) {
      const initLevel = parseLogic(ctx.params.init ?? ZERO);
      const level = initLevel === ONE ? ONE : ZERO;
      ctx.state = { level };
      ctx.initDrive(0, level);
      scheduleClockEdge(ctx, 0);
    },
    onSelf(ctx, nextVal, t) {
      ctx.state.level = nextVal;
      ctx.drive(0, nextVal, 0);
      scheduleClockEdge(ctx, t);
    },
    onParam(ctx, key, _val, t) {
      if (key === 'f' || key === 'duty') {
        ctx.cancelSelf();
        scheduleClockEdge(ctx, t);
      }
    },
  },

  LOGICIN: {
    init(ctx) {
      const v = parseLogic(ctx.params.value ?? ZERO);
      ctx.state = { value: v };
      ctx.initDrive(0, v);
    },
    onParam(ctx, key, val) {
      if (key === 'value') {
        const v = parseLogic(val);
        ctx.state.value = v;
        ctx.drive(0, v, 0);
      }
    },
  },

  LOGICOUT: {
    eval() {},
    display(ctx) {
      const val = ctx.readIn(0);
      return {
        kind: 'LOGICOUT',
        value: val,
        state: toChar(val),
        lit: val === ONE,
      };
    },
  },

  SEG7: {
    eval() {},
    display(ctx) {
      const common = ctx.params.common === 'anode' ? 'anode' : 'cathode';
      const activeVal = common === 'anode' ? ZERO : ONE;
      const raw = new Array(7);
      const bits = {};
      let segments = 0;
      for (let i = 0; i < 7; i++) {
        const v = ctx.readIn(i);
        raw[i] = v;
        const lit = v === activeVal;
        bits[INPUT_LETTERS[i]] = lit;
        if (lit) segments |= (1 << i);
      }
      return {
        kind: 'SEG7',
        common,
        segments,
        bits,
        raw,
        hex: SEG7_MASK_TO_HEX.get(segments) ?? null,
      };
    },
  },

  BCD7SEG: {
    eval(ctx) {
      const lt = ctx.readIn(4);
      const bi = ctx.readIn(5);
      const inv = Boolean(ctx.params.activeLow);
      const blankOver9 = Boolean(ctx.params.blankOver9);

      if (bi === ONE) {
        const off = inv ? ONE : ZERO;
        for (let i = 0; i < 7; i++) ctx.drive(i, off);
        return;
      }
      if (lt === ONE) {
        const on = inv ? ZERO : ONE;
        for (let i = 0; i < 7; i++) ctx.drive(i, on);
        return;
      }
      if (bi !== ZERO || lt !== ZERO) {
        for (let i = 0; i < 7; i++) ctx.drive(i, X);
        return;
      }

      const bcd = readKnownBus(ctx, 0, 4);
      if (bcd < 0) {
        for (let i = 0; i < 7; i++) ctx.drive(i, X);
        return;
      }

      const pat = (bcd > 9 && blankOver9) ? [0, 0, 0, 0, 0, 0, 0] : SEG7_TABLE[bcd];
      for (let i = 0; i < 7; i++) {
        const bit = pat[i] ? ONE : ZERO;
        ctx.drive(i, inv ? not4(bit) : bit);
      }
    },
  },

  COUNTER4: {
    init(ctx) {
      const initVal = Number.isInteger(ctx.params.init) ? (ctx.params.init & 0xf) : 0;
      ctx.state = {
        bits: [initVal & 1, (initVal >> 1) & 1, (initVal >> 2) & 1, (initVal >> 3) & 1],
        prevClk: ctx.readIn(0),
      };
      for (let i = 0; i < 4; i++) ctx.initDrive(i, ctx.state.bits[i]);
    },
    sync(ctx) {
      ctx.state.prevClk = ctx.readIn(0);
    },
    eval(ctx) {
      const s = ctx.state;
      const clk = ctx.readIn(0);
      const rst = buf4(ctx.readIn(1));
      const syncReset = Boolean(ctx.params.syncReset);
      const uncertainEdge = (s.prevClk === ZERO && clk !== ZERO) || ((s.prevClk === X || s.prevClk === Z) && clk === ONE);

      if (!syncReset) {
        if (rst === ONE) {
          s.bits[0] = s.bits[1] = s.bits[2] = s.bits[3] = ZERO;
        } else if (rst !== ZERO) {
          s.bits[0] = s.bits[1] = s.bits[2] = s.bits[3] = X;
        } else if (s.prevClk === ZERO && clk === ONE) {
          incrementBits4(s.bits);
        } else if (uncertainEdge) {
          s.bits[0] = s.bits[1] = s.bits[2] = s.bits[3] = X;
        }
      } else {
        if (s.prevClk === ZERO && clk === ONE) {
          if (rst === ONE) {
            s.bits[0] = s.bits[1] = s.bits[2] = s.bits[3] = ZERO;
          } else if (rst !== ZERO) {
            s.bits[0] = s.bits[1] = s.bits[2] = s.bits[3] = X;
          } else {
            incrementBits4(s.bits);
          }
        } else if (uncertainEdge) {
          if (rst === ONE) {
            for (let i = 0; i < 4; i++) {
              if (s.bits[i] !== ZERO) s.bits[i] = X;
            }
          } else {
            s.bits[0] = s.bits[1] = s.bits[2] = s.bits[3] = X;
          }
        }
      }

      s.prevClk = clk;
      for (let i = 0; i < 4; i++) ctx.drive(i, s.bits[i]);
    },
  },

  SHIFT8: {
    init(ctx) {
      const initVal = Number.isInteger(ctx.params.init) ? (ctx.params.init & 0xff) : 0;
      const bits = new Uint8Array(8);
      for (let i = 0; i < 8; i++) bits[i] = (initVal >> i) & 1;
      ctx.state = { bits, prevClk: ctx.readIn(1) };
      for (let i = 0; i < 8; i++) ctx.initDrive(i, bits[i]);
    },
    sync(ctx) {
      ctx.state.prevClk = ctx.readIn(1);
    },
    eval(ctx) {
      const s = ctx.state;
      const sin = ctx.readIn(0);
      const clk = ctx.readIn(1);
      const rst = buf4(ctx.readIn(2));

      if (rst === ONE) {
        s.bits.fill(ZERO);
      } else if (rst !== ZERO) {
        s.bits.fill(X);
      } else if (s.prevClk === ZERO && clk === ONE) {
        for (let i = 7; i >= 1; i--) s.bits[i] = s.bits[i - 1];
        s.bits[0] = buf4(sin);
      } else if ((s.prevClk === ZERO && clk !== ZERO) || ((s.prevClk === X || s.prevClk === Z) && clk === ONE)) {
        s.bits.fill(X);
      }

      s.prevClk = clk;
      for (let i = 0; i < 8; i++) ctx.drive(i, s.bits[i]);
    },
  },

  MUX2: {
    eval(ctx) {
      const d0 = ctx.readIn(0);
      const d1 = ctx.readIn(1);
      const sel = ctx.readIn(2);
      if (sel === ZERO) {
        ctx.drive(0, buf4(d0));
      } else if (sel === ONE) {
        ctx.drive(0, buf4(d1));
      } else {
        const b0 = buf4(d0);
        const b1 = buf4(d1);
        ctx.drive(0, (b0 === b1 && (b0 === ZERO || b0 === ONE)) ? b0 : X);
      }
    },
  },

  MUX4: {
    eval(ctx) {
      const s0 = ctx.readIn(4);
      const s1 = ctx.readIn(5);
      const s0Known = s0 === ZERO || s0 === ONE;
      const s1Known = s1 === ZERO || s1 === ONE;

      if (s0Known && s1Known) {
        ctx.drive(0, buf4(ctx.readIn((s1 << 1) | s0)));
        return;
      }

      // Check all indices compatible with unknown select lines
      let agreed = -1;
      for (let idx = 0; idx < 4; idx++) {
        if (s0Known && (idx & 1) !== s0) continue;
        if (s1Known && ((idx >> 1) & 1) !== s1) continue;
        const v = buf4(ctx.readIn(idx));
        if (v === X) {
          ctx.drive(0, X);
          return;
        }
        if (agreed === -1) agreed = v;
        else if (agreed !== v) {
          ctx.drive(0, X);
          return;
        }
      }
      ctx.drive(0, agreed === -1 ? X : agreed);
    },
  },

  DEC2TO4: {
    eval(ctx) {
      const a0 = ctx.readIn(0);
      const a1 = ctx.readIn(1);
      const en = ctx.readIn(2);
      const inv = Boolean(ctx.params.activeLow);
      const inactiveVal = inv ? ONE : ZERO;
      const activeVal = inv ? ZERO : ONE;

      if (en === ZERO) {
        for (let i = 0; i < 4; i++) ctx.drive(i, inactiveVal);
        return;
      }
      if (en !== ONE) {
        for (let i = 0; i < 4; i++) ctx.drive(i, X);
        return;
      }

      const a0Known = a0 === ZERO || a0 === ONE;
      const a1Known = a1 === ZERO || a1 === ONE;
      for (let i = 0; i < 4; i++) {
        const match0 = a0Known ? ((i & 1) === a0) : null;
        const match1 = a1Known ? (((i >> 1) & 1) === a1) : null;
        if (match0 === false || match1 === false) {
          ctx.drive(i, inactiveVal);
        } else if (match0 === true && match1 === true) {
          ctx.drive(i, activeVal);
        } else {
          ctx.drive(i, X);
        }
      }
    },
  },

  ADDER4: {
    eval(ctx) {
      let c = ctx.readIn(8);
      if (c === Z) c = X;
      for (let i = 0; i < 4; i++) {
        const a = ctx.readIn(i);
        const b = ctx.readIn(4 + i);
        if ((a === ZERO || a === ONE) && (b === ZERO || b === ONE) && (c === ZERO || c === ONE)) {
          const sum = a + b + c;
          ctx.drive(i, sum & 1);
          c = (sum >> 1) & 1;
        } else {
          // Carry out is still known if two of (a,b,c) are equal known 0 or 1
          ctx.drive(i, X);
          if ((a === ZERO && b === ZERO) || (a === ZERO && c === ZERO) || (b === ZERO && c === ZERO)) {
            c = ZERO;
          } else if ((a === ONE && b === ONE) || (a === ONE && c === ONE) || (b === ONE && c === ONE)) {
            c = ONE;
          } else {
            c = X;
          }
        }
      }
      ctx.drive(4, c);
    },
  },

  COMP4: {
    eval(ctx) {
      // Compare MSB (bit 3) down to LSB (bit 0)
      for (let i = 3; i >= 0; i--) {
        const a = ctx.readIn(i);
        const b = ctx.readIn(4 + i);
        if (a === ONE && b === ZERO) {
          ctx.drive(0, ONE);  // gt
          ctx.drive(1, ZERO); // eq
          ctx.drive(2, ZERO); // lt
          return;
        }
        if (a === ZERO && b === ONE) {
          ctx.drive(0, ZERO);
          ctx.drive(1, ZERO);
          ctx.drive(2, ONE);
          return;
        }
        if ((a !== ZERO && a !== ONE) || (b !== ZERO && b !== ONE)) {
          // Even with an X at bit i, some relations may be ruled out:
          // e.g. if a=1, b=X -> a cannot be < b so lt=0 (assuming higher bits equal)
          const gt = (a === ZERO || b === ONE) ? ZERO : X;
          const lt = (a === ONE || b === ZERO) ? ZERO : X;
          ctx.drive(0, gt);
          ctx.drive(1, X);
          ctx.drive(2, lt);
          return;
        }
      }
      ctx.drive(0, ZERO);
      ctx.drive(1, ONE);
      ctx.drive(2, ZERO);
    },
  },

  REG4: {
    init(ctx) {
      const initVal = Number.isInteger(ctx.params.init) ? (ctx.params.init & 0xf) : 0;
      const bits = new Uint8Array(4);
      for (let i = 0; i < 4; i++) bits[i] = (initVal >> i) & 1;
      ctx.state = { bits, prevClk: ctx.readIn(4) };
      for (let i = 0; i < 4; i++) ctx.initDrive(i, bits[i]);
    },
    sync(ctx) {
      ctx.state.prevClk = ctx.readIn(4);
    },
    eval(ctx) {
      const s = ctx.state;
      const clk = ctx.readIn(4);
      const en = ctx.readIn(5);
      const rst = buf4(ctx.readIn(6));

      if (rst === ONE) {
        s.bits.fill(ZERO);
      } else if (rst !== ZERO) {
        s.bits.fill(X);
      } else if (s.prevClk === ZERO && clk === ONE) {
        if (en === ONE) {
          for (let i = 0; i < 4; i++) s.bits[i] = buf4(ctx.readIn(i));
        } else if (en !== ZERO) {
          for (let i = 0; i < 4; i++) {
            const d = buf4(ctx.readIn(i));
            if (d !== s.bits[i]) s.bits[i] = X;
          }
        }
      } else if ((s.prevClk === ZERO && clk !== ZERO) || ((s.prevClk === X || s.prevClk === Z) && clk === ONE)) {
        if (en !== ZERO) {
          for (let i = 0; i < 4; i++) {
            if (en !== ONE || buf4(ctx.readIn(i)) !== s.bits[i]) s.bits[i] = X;
          }
        }
      }

      s.prevClk = clk;
      for (let i = 0; i < 4; i++) ctx.drive(i, s.bits[i]);
    },
  },
};

function incrementBits4(bits) {
  let val = 0;
  for (let i = 0; i < 4; i++) {
    if (bits[i] !== ZERO && bits[i] !== ONE) {
      bits[0] = bits[1] = bits[2] = bits[3] = X;
      return;
    }
    val |= (bits[i] << i);
  }
  val = (val + 1) & 0xf;
  for (let i = 0; i < 4; i++) bits[i] = (val >> i) & 1;
}
