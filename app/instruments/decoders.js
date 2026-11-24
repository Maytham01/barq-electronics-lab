/**
 * Digital protocol decoders (UART, I2C, SPI) and IEEE-1364 VCD export.
 * Pure JS (Node 22 + Browser), zero DOM dependencies.
 * Values follow CONTRACT §8.3: 0 = LOW, 1 = HIGH, 2 = X, 3 = Z.
 */

const VAL_CHAR = ['0', '1', 'x', 'z'];

/**
 * Sample a step-wise digital waveform { t, y } at timestamp `ts` using binary search (zero-order hold).
 */
export function sampleLogicAt(t, y, ts) {
  const n = t.length;
  if (n === 0) return 2; // X
  if (ts < t[0]) return y[0];
  if (ts >= t[n - 1]) return y[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (t[mid] <= ts) lo = mid + 1;
    else hi = mid - 1;
  }
  return y[Math.max(0, hi)];
}

/**
 * Estimate UART baud rate from shortest pulse width in a digital signal.
 */
export function estimateBaudRate(t, y) {
  if (!t || t.length < 3) return 9600;
  let minPulse = Infinity;
  let lastT = t[0];
  let lastV = y[0];
  for (let i = 1; i < t.length; i++) {
    if (y[i] !== lastV) {
      const dt = t[i] - lastT;
      if (dt > 1e-9 && dt < minPulse) minPulse = dt;
      lastT = t[i];
      lastV = y[i];
    }
  }
  if (!Number.isFinite(minPulse) || minPulse <= 0) return 9600;
  const est = 1 / minPulse;
  const standard = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 1000000];
  let best = Math.round(est);
  for (const b of standard) {
    if (Math.abs(est - b) / b < 0.08) {
      best = b;
      break;
    }
  }
  return best;
}

/**
 * Decode UART frames from a single digital channel { t, y }.
 * @param {{ t: ArrayLike<number>, y: ArrayLike<number> }} sig
 * @param {{ baud?: number, dataBits?: number, parity?: 'none'|'even'|'odd', stopBits?: number, idleHigh?: boolean }} [opts]
 * @returns {Array<{ tStart: number, tEnd: number, byte: number, char: string, parityOk: boolean, framingOk: boolean, bits: number[] }>}
 */
export function decodeUART(sig, opts = {}) {
  const { t, y } = sig || {};
  if (!t || !y || t.length < 2) return [];

  const baud = opts.baud && opts.baud > 0 ? opts.baud : estimateBaudRate(t, y);
  const bitTime = 1 / baud;
  const dataBits = opts.dataBits ?? 8;
  const parity = opts.parity ?? 'none';
  const stopBits = opts.stopBits ?? 1;
  const idleVal = opts.idleHigh === false ? 0 : 1;
  const startVal = idleVal === 1 ? 0 : 1;

  const frames = [];
  const tMax = t[t.length - 1];
  let i = 0;

  // Locate transitions to start bits
  while (i < t.length - 1) {
    // Advance until signal is in idleVal then transitions to startVal
    let startTime = NaN;
    while (i < t.length - 1) {
      const cur = y[i];
      const nxt = y[i + 1];
      if (cur === idleVal && nxt === startVal) {
        startTime = t[i + 1];
        i++;
        break;
      }
      // Also handle signal starting directly in startVal at index 0 if idle wasn't seen
      if (i === 0 && cur === startVal && opts.allowInitialStart) {
        startTime = t[0];
        break;
      }
      i++;
    }
    if (!Number.isFinite(startTime)) break;

    // Verify start bit center
    const startCenter = sampleLogicAt(t, y, startTime + 0.5 * bitTime);
    if (startCenter !== startVal) continue;

    let byteVal = 0;
    const bits = [];
    let hasX = false;
    let ones = 0;

    for (let b = 0; b < dataBits; b++) {
      const sampleT = startTime + (1.5 + b) * bitTime;
      if (sampleT > tMax) { hasX = true; break; }
      const raw = sampleLogicAt(t, y, sampleT);
      const bit = idleVal === 1 ? raw : (raw === 0 ? 1 : raw === 1 ? 0 : raw);
      if (bit !== 0 && bit !== 1) hasX = true;
      else if (bit === 1) {
        byteVal |= (1 << b);
        ones++;
      }
      bits.push(bit);
    }

    let parityOk = true;
    let offset = 1.5 + dataBits;
    if (parity !== 'none') {
      const pSample = sampleLogicAt(t, y, startTime + offset * bitTime);
      if (pSample !== 0 && pSample !== 1) parityOk = false;
      else {
        const expected = parity === 'even' ? (ones % 2) : ((ones + 1) % 2);
        parityOk = pSample === expected;
      }
      offset += 1;
    }

    const stopSample = sampleLogicAt(t, y, startTime + offset * bitTime);
    const framingOk = !hasX && stopSample === idleVal;
    const totalBits = 1 + dataBits + (parity !== 'none' ? 1 : 0) + stopBits;
    const tEnd = startTime + totalBits * bitTime;

    frames.push({
      tStart: startTime,
      tEnd,
      byte: byteVal,
      char: byteVal >= 32 && byteVal < 127 ? String.fromCharCode(byteVal) : '.',
      parityOk,
      framingOk,
      bits,
    });

    // Advance index past the middle of the stop bit so next start bit can be caught cleanly
    const resumeT = startTime + (totalBits - 0.35) * bitTime;
    while (i < t.length - 1 && t[i + 1] < resumeT) i++;
  }

  return frames;
}

/**
 * Decode I2C bus transactions from SCL and SDA signals.
 * @param {{ t: ArrayLike<number>, y: ArrayLike<number> }} scl
 * @param {{ t: ArrayLike<number>, y: ArrayLike<number> }} sda
 * @returns {Array<{ kind: 'start'|'rstart'|'stop'|'addr'|'data', tStart: number, tEnd: number, value?: number, rw?: 'W'|'R', ack?: boolean }>}
 */
export function decodeI2C(scl, sda) {
  if (!scl?.t?.length || !sda?.t?.length) return [];

  // Build merged sorted transition timeline
  const events = [];
  for (let i = 1; i < scl.t.length; i++) {
    if (scl.y[i] !== scl.y[i - 1]) events.push({ t: scl.t[i], line: 'scl', val: scl.y[i], prev: scl.y[i - 1] });
  }
  for (let i = 1; i < sda.t.length; i++) {
    if (sda.y[i] !== sda.y[i - 1]) events.push({ t: sda.t[i], line: 'sda', val: sda.y[i], prev: sda.y[i - 1] });
  }
  events.sort((a, b) => a.t - b.t);

  const items = [];
  let inTx = false;
  let expectingAddr = false;
  let bitBuf = [];
  let byteStart = 0;

  for (const ev of events) {
    const curScl = ev.line === 'scl' ? ev.val : sampleLogicAt(scl.t, scl.y, ev.t);
    const curSda = ev.line === 'sda' ? ev.val : sampleLogicAt(sda.t, sda.y, ev.t);

    if (ev.line === 'sda' && curScl === 1) {
      if (ev.prev === 1 && ev.val === 0) {
        // START or Repeated START
        items.push({ kind: inTx ? 'rstart' : 'start', tStart: ev.t, tEnd: ev.t });
        inTx = true;
        expectingAddr = true;
        bitBuf = [];
        continue;
      }
      if (ev.prev === 0 && ev.val === 1 && inTx) {
        // STOP
        items.push({ kind: 'stop', tStart: ev.t, tEnd: ev.t });
        inTx = false;
        expectingAddr = false;
        bitBuf = [];
        continue;
      }
    }

    if (inTx && ev.line === 'scl' && ev.prev === 0 && ev.val === 1) {
      // Rising edge of SCL: sample SDA
      if (bitBuf.length === 0) byteStart = ev.t;
      bitBuf.push({ t: ev.t, bit: curSda === 1 ? 1 : 0 });

      if (bitBuf.length === 9) {
        let rawByte = 0;
        for (let k = 0; k < 8; k++) rawByte = (rawByte << 1) | bitBuf[k].bit;
        const ack = bitBuf[8].bit === 0;
        if (expectingAddr) {
          items.push({
            kind: 'addr',
            tStart: byteStart,
            tEnd: bitBuf[8].t,
            value: rawByte >> 1,
            rw: (rawByte & 1) ? 'R' : 'W',
            ack,
          });
          expectingAddr = false;
        } else {
          items.push({
            kind: 'data',
            tStart: byteStart,
            tEnd: bitBuf[8].t,
            value: rawByte,
            ack,
          });
        }
        bitBuf = [];
      }
    }
  }

  return items;
}

/**
 * Decode SPI transactions from SCLK, MOSI, optional MISO, optional CS.
 * @param {{ sclk: {t,y}, mosi?: {t,y}, miso?: {t,y}, cs?: {t,y} }} chs
 * @param {{ cpol?: 0|1, cpha?: 0|1, msbFirst?: boolean, csActiveLow?: boolean, wordBits?: number }} [opts]
 * @returns {Array<{ tStart: number, tEnd: number, mosi: number, miso: number }>}
 */
export function decodeSPI(chs, opts = {}) {
  const { sclk, mosi, miso, cs } = chs || {};
  if (!sclk?.t?.length) return [];

  const cpol = opts.cpol ?? 0;
  const cpha = opts.cpha ?? 0;
  const msbFirst = opts.msbFirst !== false;
  const csActiveVal = opts.csActiveLow === false ? 1 : 0;
  const wordBits = opts.wordBits ?? 8;

  // Sample on leading edge when cpha===0, trailing edge when cpha===1
  const sampleTransition = (cpol ^ cpha) === 0 ? [0, 1] : [1, 0];

  const frames = [];
  let bitsMosi = [];
  let bitsMiso = [];
  let wordStart = 0;

  for (let i = 1; i < sclk.t.length; i++) {
    const prev = sclk.y[i - 1];
    const curr = sclk.y[i];
    const ts = sclk.t[i];

    if (cs?.t?.length) {
      const csVal = sampleLogicAt(cs.t, cs.y, ts);
      if (csVal !== csActiveVal) {
        bitsMosi = [];
        bitsMiso = [];
        continue;
      }
    }

    if (prev === sampleTransition[0] && curr === sampleTransition[1]) {
      if (bitsMosi.length === 0) wordStart = ts;
      const bMosi = mosi?.t?.length ? (sampleLogicAt(mosi.t, mosi.y, ts) === 1 ? 1 : 0) : 0;
      const bMiso = miso?.t?.length ? (sampleLogicAt(miso.t, miso.y, ts) === 1 ? 1 : 0) : 0;
      bitsMosi.push(bMosi);
      bitsMiso.push(bMiso);

      if (bitsMosi.length === wordBits) {
        let vMosi = 0;
        let vMiso = 0;
        for (let k = 0; k < wordBits; k++) {
          const shift = msbFirst ? (wordBits - 1 - k) : k;
          vMosi |= bitsMosi[k] << shift;
          vMiso |= bitsMiso[k] << shift;
        }
        frames.push({ tStart: wordStart, tEnd: ts, mosi: vMosi, miso: vMiso });
        bitsMosi = [];
        bitsMiso = [];
      }
    }
  }

  return frames;
}

/**
 * Fallback IEEE-1364 Value Change Dump (VCD) exporter when A04's `toVCD` isn't loaded.
 * @param {Record<string, { t: ArrayLike<number>, y: ArrayLike<number> }>} signals
 * @param {{ timescale?: string, timescaleSec?: number, moduleName?: string, version?: string }} [opts]
 */
export function generateVCD(signals, opts = {}) {
  const entries = Object.entries(signals || {});
  const timescale = opts.timescale || '1ns';
  const timescaleSec = opts.timescaleSec || 1e-9;
  const moduleName = opts.moduleName || 'barq_logic';
  const version = opts.version || 'BARQ Logic Analyzer v1';

  const lines = [
    `$version ${version} $end`,
    `$timescale ${timescale} $end`,
    `$scope module ${moduleName} $end`,
  ];

  const syms = entries.map(([name], idx) => {
    const id = idx < 26 ? String.fromCharCode(33 + idx) : `v${idx}`;
    const safeName = String(name).replace(/\s+/g, '_');
    lines.push(`$var wire 1 ${id} ${safeName} $end`);
    return { name, id };
  });

  lines.push('$upscope $end', '$enddefinitions $end');

  if (entries.length === 0) return lines.join('\n') + '\n';

  // Collect all unique transition timestamps
  const events = [];
  for (let sIdx = 0; sIdx < entries.length; sIdx++) {
    const { t, y } = entries[sIdx][1];
    if (!t || !y || t.length === 0) continue;
    const id = syms[sIdx].id;
    let last = -1;
    for (let i = 0; i < t.length; i++) {
      const val = y[i];
      if (i === 0 || val !== last) {
        const tick = Math.max(0, Math.round(t[i] / timescaleSec));
        events.push({ tick, id, val: VAL_CHAR[val] || 'x', initial: i === 0 });
        last = val;
      }
    }
  }

  events.sort((a, b) => a.tick - b.tick);

  // Initial dumpvars at first tick (or #0)
  const firstDump = [];
  for (let sIdx = 0; sIdx < entries.length; sIdx++) {
    const { y } = entries[sIdx][1];
    const v = y && y.length ? (VAL_CHAR[y[0]] || 'x') : 'x';
    firstDump.push(`${v}${syms[sIdx].id}`);
  }
  lines.push('#0', '$dumpvars', ...firstDump, '$end');

  let curTick = -1;
  for (const ev of events) {
    if (ev.initial && ev.tick === 0) continue;
    if (ev.tick !== curTick) {
      curTick = ev.tick;
      lines.push(`#${curTick}`);
    }
    lines.push(`${ev.val}${ev.id}`);
  }

  return lines.join('\n') + '\n';
}
