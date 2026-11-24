/**
 * Synthetic multi-domain circuit source & CONTRACT §8.4 mock session.
 * Powers `app/dev/instruments.html` and automated API tests without requiring the worker runtime.
 * Pure JS (Node 22 + Browser).
 */

export const SYNTH_PRESETS = [
  { id: 'rc-filter', name: { ar: 'مرشّح RC وطور الموجة', en: 'RC Filter & Phase' } },
  { id: 'timer555', name: { ar: 'مذبذب 555 ومعدّل PWM', en: '555 Astable & PWM' } },
  { id: 'rectifier', name: { ar: 'مقوّم قنطري ومكثّف تنعيم', en: 'Bridge Rectifier + Ripple' } },
  { id: 'digital-bus', name: { ar: 'ناقل رقمي UART / I²C / SPI', en: 'Digital UART / I²C / SPI' } },
  { id: 'semiconductors', name: { ar: 'منحنيات أشباه الموصّلات I–V', en: 'Semiconductor I–V Family' } },
];

export function buildSynthDoc(preset = 'rc-filter') {
  const baseMeta = {
    title: { ar: 'مختبر الأجهزة الاصطناعي', en: 'Synthetic Instrument Bench' },
    created: '2026-11-25T00:00:00.000Z',
    modified: '2026-11-25T00:00:00.000Z',
  };

  return {
    format: 'barq',
    version: 1,
    meta: baseMeta,
    parts: [
      { id: 'GND1', type: 'GND', x: 8, y: 14, rot: 0, params: {} },
      { id: 'VDC1', type: 'VDC', x: 8, y: 8, rot: 0, params: { V: 5.0 } },
      { id: 'BAT1', type: 'BAT', x: 14, y: 8, rot: 0, params: { V: 9.0, Rint: 0.5 } },
      { id: 'FG1', type: 'FGEN', x: 20, y: 8, rot: 0, params: { wave: 'sine', amp: 4.0, offset: 0, f: 1000, duty: 0.5 } },
      { id: 'R1', type: 'R', x: 26, y: 6, rot: 0, params: { R: 1000 } },
      { id: 'C1', type: 'C', x: 30, y: 10, rot: 90, params: { C: 100e-9 } },
      { id: 'AM1', type: 'AMMETER', x: 26, y: 10, rot: 0, params: {} },
      { id: 'D1', type: 'D', x: 34, y: 6, rot: 0, params: { model: '1N4148' } },
      { id: 'DZ1', type: 'ZD', x: 34, y: 10, rot: 0, params: { model: '1N4733A' } },
      { id: 'LED1', type: 'LED', x: 34, y: 14, rot: 0, params: { color: 'red', model: 'LED_RED' } },
      { id: 'Q1', type: 'NPN', x: 40, y: 8, rot: 0, params: { model: '2N2222' } },
      { id: 'M1', type: 'NMOS', x: 46, y: 8, rot: 0, params: { model: '2N7000' } },
    ],
    wires: [
      { id: 'w1', points: [[20, 6], [24, 6]] },
      { id: 'w2', points: [[28, 6], [30, 6], [30, 8]] },
      { id: 'w3', points: [[8, 6], [14, 6]] },
    ],
    probes: [],
    sim: { mode: 'realtime', speed: 0.01 },
    view: { x: 0, y: 0, zoom: 1 },
    preset,
  };
}

function evalFgen(p, t) {
  const wave = (p.wave || 'sine').toLowerCase();
  const amp = Number(p.amp ?? 5);
  const offset = Number(p.offset ?? 0);
  const f = Math.max(0.01, Number(p.f ?? 1000));
  const duty = Math.max(0.05, Math.min(0.95, Number(p.duty ?? 0.5)));
  const ph = (t * f) % 1;
  const u = ph < 0 ? ph + 1 : ph;

  if (wave === 'sine') return offset + amp * Math.sin(2 * Math.PI * u);
  if (wave === 'square') {
    const edge = 0.004;
    if (u < duty - edge) return offset + amp;
    if (u < duty + edge) return offset + amp * (1 - 2 * ((u - (duty - edge)) / (2 * edge)));
    if (u < 1 - edge) return offset - amp;
    return offset + amp * (-1 + (u - (1 - edge)) / edge);
  }
  if (wave === 'triangle') {
    return u < duty
      ? offset + amp * (-1 + (2 * u) / duty)
      : offset + amp * (1 - (2 * (u - duty)) / (1 - duty));
  }
  if (wave === 'saw') return offset + amp * (-1 + 2 * u);
  return offset + amp * Math.sin(2 * Math.PI * u);
}

// Precompute realistic repeating UART / I2C / SPI digital patterns over a 2 ms cycle
function evalDigitalBus(net, t) {
  const cyc = ((t % 2e-3) + 2e-3) % 2e-3;

  if (net === 'CLK') {
    return ((t * 5000) % 1) < 0.5 ? 1 : 0;
  }

  if (net === 'UART_TX') {
    const baud = 115200;
    const bt = 1 / baud;
    const msg = 'BARQ!';
    const idx = Math.floor(cyc / bt);
    const frameIdx = Math.floor(idx / 10);
    const bitInFrame = idx % 10;
    if (frameIdx >= msg.length) return 1; // idle high
    if (bitInFrame === 0) return 0; // start
    if (bitInFrame === 9) return 1; // stop
    return (msg.charCodeAt(frameIdx) >> (bitInFrame - 1)) & 1;
  }

  // I2C frame occupying [0.1ms .. 0.95ms]
  const i2cBits = [1, 0, 0, 1, 0, 0, 0, 0, 0,  0, 0, 1, 0, 1, 0, 1, 0, 1]; // 0x48 W ACK, 0x2A NACK
  const i2cStep = 40e-6;
  if (net === 'I2C_SCL' || net === 'I2C_SDA') {
    if (cyc < 100e-6 || cyc > 100e-6 + (i2cBits.length + 2) * i2cStep) return 1;
    const rel = cyc - 100e-6;
    if (rel < i2cStep * 0.5) { // START
      return net === 'I2C_SCL' ? 1 : (rel < i2cStep * 0.2 ? 1 : 0);
    }
    const bRel = rel - i2cStep * 0.5;
    const bIdx = Math.floor(bRel / i2cStep);
    if (bIdx < i2cBits.length) {
      const sub = (bRel % i2cStep) / i2cStep;
      if (net === 'I2C_SCL') return sub >= 0.25 && sub < 0.75 ? 1 : 0;
      return i2cBits[bIdx];
    }
    const stopRel = bRel - i2cBits.length * i2cStep;
    if (net === 'I2C_SCL') return stopRel < i2cStep * 0.2 ? 0 : 1;
    return stopRel < i2cStep * 0.6 ? 0 : 1;
  }

  // SPI frame occupying [0.2ms .. 0.6ms] sending MOSI=0xA5, MISO=0x3C
  const spiSlot = 20e-6;
  if (net.startsWith('SPI_')) {
    const start = 200e-6;
    const total = 8 * spiSlot;
    if (cyc < start || cyc >= start + total) {
      if (net === 'SPI_CS') return 1;
      if (net === 'SPI_SCK') return 0;
      return 0;
    }
    if (net === 'SPI_CS') return 0;
    const rel = cyc - start;
    const bitIdx = Math.floor(rel / spiSlot);
    const sub = (rel % spiSlot) / spiSlot;
    if (net === 'SPI_SCK') return sub >= 0.45 && sub < 0.9 ? 1 : 0;
    const byte = net === 'SPI_MOSI' ? 0xA5 : 0x3C;
    return (byte >> (7 - bitIdx)) & 1;
  }

  return 0;
}

/**
 * Create a self-contained CONTRACT §8.4 session driven by synthetic physics.
 */
export function createSynthSession(bus, initialPreset = 'rc-filter') {
  let doc = buildSynthDoc(initialPreset);
  let preset = initialPreset;
  let simTime = 0;
  let running = true;
  let speed = 0.004; // 4 ms/s so 1 kHz waves animate at ~4 cycles/sec cleanly
  let timer = null;

  const analogNets = ['0', 'VIN', 'VOUT', 'VCC', 'VBAT', 'N_CAP', 'N_OUT', 'N_RECT'];
  const digitalNets = ['CLK', 'UART_TX', 'I2C_SCL', 'I2C_SDA', 'SPI_CS', 'SPI_SCK', 'SPI_MOSI', 'SPI_MISO'];
  const allNets = [...analogNets, ...digitalNets];
  const partOrder = doc.parts.map((p) => p.id);
  const pinOrder = [];
  for (const p of doc.parts) {
    if (p.type === 'R' || p.type === 'C' || p.type === 'D' || p.type === 'LED' || p.type === 'AMMETER') {
      pinOrder.push([p.id, p.type === 'D' || p.type === 'LED' ? 'a' : 'a']);
      pinOrder.push([p.id, p.type === 'D' || p.type === 'LED' ? 'k' : 'b']);
    } else if (p.type === 'VDC' || p.type === 'BAT' || p.type === 'FGEN') {
      pinOrder.push([p.id, 'p'], [p.id, 'n']);
    }
  }

  const subs = new Set();

  function getPart(id) {
    return doc.parts.find((p) => p.id === id);
  }

  function evalNet(net, t) {
    const fg = getPart('FG1')?.params || { wave: 'sine', amp: 4, offset: 0, f: 1000, duty: 0.5 };
    const vdc = Number(getPart('VDC1')?.params?.V ?? 5);
    const bat = Number(getPart('BAT1')?.params?.V ?? 9);
    const r1 = Math.max(1, Number(getPart('R1')?.params?.R ?? 1000));
    const c1 = Math.max(1e-12, Number(getPart('C1')?.params?.C ?? 100e-9));
    const fc = 1 / (2 * Math.PI * r1 * c1);

    if (net === '0') return 0;
    if (net === 'VCC') return vdc;
    if (net === 'VBAT') return bat * 0.99;

    if (preset === 'timer555') {
      const f555 = 650;
      const period = 1 / f555;
      const ph = ((t % period) + period) % period;
      const tHigh = 0.62 * period;
      if (net === 'VIN' || net === 'N_OUT') {
        const tr = 2e-6;
        if (ph < tr) return vdc * (ph / tr);
        if (ph < tHigh) return vdc;
        if (ph < tHigh + tr) return vdc * (1 - (ph - tHigh) / tr);
        return 0;
      }
      if (net === 'VOUT' || net === 'N_CAP') {
        const vLo = vdc / 3;
        const vHi = (2 * vdc) / 3;
        return ph < tHigh
          ? vLo + (vHi - vLo) * (1 - Math.exp(-3.2 * (ph / tHigh)))
          : vHi * Math.exp(-1.1 * ((ph - tHigh) / (period - tHigh))) + vLo * (1 - Math.exp(-1.1 * ((ph - tHigh) / (period - tHigh))));
      }
    }

    if (preset === 'rectifier') {
      const vac = 12 * Math.SQRT2 * Math.sin(2 * Math.PI * 50 * t);
      if (net === 'VIN') return vac;
      const vPeak = 12 * Math.SQRT2 - 1.4;
      const absSin = Math.abs(vac) - 1.4;
      const cyc = ((t % 0.01) + 0.01) % 0.01;
      const vRipple = vPeak * Math.exp(-cyc / 0.055);
      if (net === 'VOUT' || net === 'N_RECT') return Math.max(absSin, vRipple);
    }

    // Default RC filter / FGEN driven
    if (net === 'VIN') return evalFgen(fg, t);
    if (net === 'VOUT') {
      const f = Math.max(0.01, Number(fg.f ?? 1000));
      const gain = 1 / Math.hypot(1, f / fc);
      const phi = -Math.atan(f / fc);
      const amp = Number(fg.amp ?? 4) * gain;
      const offset = Number(fg.offset ?? 0);
      if ((fg.wave || 'sine') === 'sine') {
        return offset + amp * Math.sin(2 * Math.PI * f * t + phi);
      }
      // First-order exponential approximation for non-sinusoidal FGEN waves
      return offset + (evalFgen(fg, t - 1 / (2 * Math.PI * f)) - offset) * gain;
    }

    return 0;
  }

  function buildFrame(t) {
    const v = new Float32Array(allNets.length);
    const dig = new Uint8Array(allNets.length).fill(255);
    for (let i = 0; i < allNets.length; i++) {
      const name = allNets[i];
      if (digitalNets.includes(name)) {
        const d = evalDigitalBus(name, t);
        dig[i] = d;
        v[i] = d === 1 ? 5 : 0;
      } else {
        v[i] = evalNet(name, t);
      }
    }
    const vdc = Number(getPart('VDC1')?.params?.V ?? 5);
    const bat = Number(getPart('BAT1')?.params?.V ?? 9);
    const r1 = Math.max(1, Number(getPart('R1')?.params?.R ?? 1000));
    const iLoad = vdc / r1;

    const p = new Float32Array(partOrder.length);
    const pinI = new Float32Array(pinOrder.length);
    const vdcIdx = partOrder.indexOf('VDC1');
    const batIdx = partOrder.indexOf('BAT1');
    const r1Idx = partOrder.indexOf('R1');
    if (vdcIdx >= 0) p[vdcIdx] = -vdc * iLoad;
    if (batIdx >= 0) p[batIdx] = -bat * (bat / 200);
    if (r1Idx >= 0) p[r1Idx] = vdc * iLoad;

    for (let i = 0; i < pinOrder.length; i++) {
      const [pid, pin] = pinOrder[i];
      if (pid === 'VDC1') pinI[i] = pin === 'p' ? -iLoad : iLoad;
      else if (pid === 'BAT1') pinI[i] = pin === 'p' ? -(bat / 200) : (bat / 200);
      else if (pid === 'AM1') pinI[i] = pin === 'a' ? (evalNet('VIN', t) - evalNet('VOUT', t)) / r1 : -(evalNet('VIN', t) - evalNet('VOUT', t)) / r1;
      else if (pid === 'R1') pinI[i] = pin === 'a' ? iLoad : -iLoad;
    }

    return {
      t,
      v,
      pinI,
      p,
      dig,
      display: { LED1: Math.max(0, Math.min(1, vdc / 5)) },
    };
  }

  const topology = {
    nets: allNets,
    parts: partOrder,
    pins: pinOrder,
  };

  let latestFrame = buildFrame(0);

  function emitTopology() {
    bus?.emit?.('sim:topology', topology);
  }

  function advance(dtWall = 1 / 60) {
    const dtSim = Math.max(1e-6, dtWall * speed);
    const steps = preset === 'digital-bus' ? 160 : 64;
    const t0 = simTime;
    const dt = dtSim / steps;

    for (const sub of subs) {
      const tArr = new Float64Array(steps);
      const yArr = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const ts = t0 + (i + 1) * dt;
        tArr[i] = ts;
        if (sub.spec.kind === 'v') {
          yArr[i] = evalNet(sub.spec.net, ts);
        } else if (sub.spec.kind === 'vd') {
          yArr[i] = evalNet(sub.spec.net, ts) - evalNet(sub.spec.netB || '0', ts);
        } else if (sub.spec.kind === 'i') {
          const r1 = Math.max(1, Number(getPart('R1')?.params?.R ?? 1000));
          yArr[i] = (evalNet('VIN', ts) - evalNet('VOUT', ts)) / r1;
        } else if (sub.spec.kind === 'd') {
          yArr[i] = evalDigitalBus(sub.spec.net, ts);
        }
      }
      for (const fn of sub.listeners) fn({ t: tArr, y: yArr });
    }

    simTime += dtSim;
    latestFrame = buildFrame(simTime);
    bus?.emit?.('sim:frame', latestFrame);
    bus?.emit?.('sim:status', { status: running ? 'running' : 'paused', t: simTime, speed });
  }

  function startLoop() {
    if (timer || typeof setInterval === 'undefined') return;
    timer = setInterval(() => {
      if (running) advance(1 / 60);
    }, 16);
  }

  return {
    get topology() { return topology; },
    get frame() { return latestFrame; },
    get speed() { return speed; },
    set speed(v) { speed = typeof v === 'number' ? v : 0.004; },
    get preset() { return preset; },
    setPreset(p) {
      preset = p;
      simTime = 0;
      advance(1 / 60);
    },
    load(nextDoc) {
      if (nextDoc) doc = nextDoc;
      emitTopology();
      advance(1 / 60);
    },
    play() {
      running = true;
      startLoop();
      bus?.emit?.('sim:status', { status: 'running', t: simTime, speed });
    },
    pause() {
      running = false;
      bus?.emit?.('sim:status', { status: 'paused', t: simTime, speed });
    },
    step(dtWall = 1 / 60) {
      advance(dtWall);
    },
    reset() {
      simTime = 0;
      latestFrame = buildFrame(0);
      bus?.emit?.('sim:frame', latestFrame);
    },
    destroy() {
      if (timer) { clearInterval(timer); timer = null; }
      subs.clear();
    },
    setParam(partId, key, value) {
      const part = getPart(partId);
      if (part) {
        part.params = part.params || {};
        part.params[key] = value;
      }
      latestFrame = buildFrame(simTime);
      bus?.emit?.('sim:frame', latestFrame);
    },
    subscribe(spec, opts = {}) {
      const entry = { spec, opts, listeners: new Set() };
      subs.add(entry);
      return {
        on(fn) {
          entry.listeners.add(fn);
          return () => entry.listeners.delete(fn);
        },
        off() {
          entry.listeners.clear();
          subs.delete(entry);
        },
      };
    },
    async analyze(kind, opts = {}) {
      if (kind === 'op') {
        const targetDoc = opts.doc || doc;
        const r1 = Math.max(1, Number(targetDoc.parts?.find((p) => p.id === 'R1')?.params?.R ?? 1000));
        const vdc = Number(targetDoc.parts?.find((p) => p.id === 'VDC1')?.params?.V ?? 5);
        // Check if test current source IDC was injected on a copy for resistance
        const testIdc = targetDoc.parts?.find((p) => p.id?.startsWith('__DMM_I'));
        if (testIdc) {
          const iTest = Number(testIdc.params?.I ?? 1e-3);
          const lblA = targetDoc.parts?.find((p) => p.id === '__DMM_LA')?.params?.name;
          const vObj = { '0': 0, VIN: 0, VOUT: r1 * iTest, VCC: 0 };
          if (lblA) vObj[lblA] = r1 * iTest;
          return { ok: true, v: vObj, i: { R1: iTest }, iters: 1, method: 'newton' };
        }
        return {
          ok: true,
          v: { '0': 0, VIN: vdc, VOUT: vdc, VCC: vdc, VBAT: 9 },
          i: { R1: vdc / r1 },
          iters: 2,
          method: 'newton',
        };
      }

      if (kind === 'ac') {
        const fstart = Math.max(0.1, Number(opts.fstart ?? 10));
        const fstop = Math.max(fstart * 10, Number(opts.fstop ?? 1e6));
        const ptsPerDec = Math.max(5, Number(opts.points ?? 30));
        const decades = Math.log10(fstop / fstart);
        const count = Math.max(20, Math.round(decades * ptsPerDec));
        const r1 = Math.max(1, Number(getPart('R1')?.params?.R ?? 1000));
        const c1 = Math.max(1e-12, Number(getPart('C1')?.params?.C ?? 100e-9));
        const fc = 1 / (2 * Math.PI * r1 * c1);

        const f = new Float64Array(count);
        const reIn = new Float64Array(count).fill(1);
        const imIn = new Float64Array(count).fill(0);
        const reOut = new Float64Array(count);
        const imOut = new Float64Array(count);

        for (let i = 0; i < count; i++) {
          const fi = fstart * Math.pow(fstop / fstart, i / (count - 1));
          f[i] = fi;
          const w = fi / fc;
          const den = 1 + w * w;
          reOut[i] = 1 / den;
          imOut[i] = -w / den;
        }
        return { ok: true, f, v: { VIN: { re: reIn, im: imIn }, VOUT: { re: reOut, im: imOut } } };
      }

      if (kind === 'dc') {
        const start = Number(opts.start ?? -2);
        const stop = Number(opts.stop ?? 5);
        const step = Math.max(1e-3, Math.abs(Number(opts.step ?? 0.05)));
        const n = Math.max(2, Math.floor((stop - start) / step) + 1);
        const x = new Float64Array(n);
        const iArr = new Float64Array(n);
        const partType = opts.partType || 'D';
        const stepVal = Number(opts.stepParamValue ?? (partType === 'NPN' || partType === 'PNP' ? 40e-6 : 3.0));

        for (let k = 0; k < n; k++) {
          const v = start + k * step;
          x[k] = v;
          if (partType === 'ZD') {
            const is = 1e-12, vt = 0.02585 * 1.8;
            const fwd = is * (Math.exp(Math.min(v, 0.9) / vt) - 1) + Math.max(0, v - 0.72) / 5;
            const vz = -5.1;
            const rev = v < vz ? -Math.exp((-v + vz) / 0.08) * 1e-3 - (vz - v) / 12 : -1e-9;
            iArr[k] = v >= 0 ? fwd : rev;
          } else if (partType === 'LED') {
            const vt = 0.02585 * 2.1;
            iArr[k] = v > 0 ? Math.min(0.08, 1e-16 * (Math.exp(Math.min(v, 2.2) / vt) - 1) + Math.max(0, v - 1.82) / 12) : -1e-9;
          } else if (partType === 'NPN' || partType === 'PNP') {
            const beta = 180;
            const vce = v;
            const icSat = beta * stepVal;
            const early = 1 + Math.max(0, vce) / 80;
            iArr[k] = vce >= 0 ? icSat * Math.tanh(vce / 0.25) * early : -1e-6;
          } else if (partType === 'NMOS' || partType === 'PMOS') {
            const vto = 1.8;
            const kp = 0.02;
            const vgs = stepVal;
            if (vgs <= vto || v <= 0) iArr[k] = 0;
            else {
              const vov = vgs - vto;
              iArr[k] = v < vov
                ? kp * (vov * v - 0.5 * v * v) * (1 + 0.02 * v)
                : 0.5 * kp * vov * vov * (1 + 0.02 * v);
            }
          } else {
            // 1N4148 Shockley diode
            const vt = 0.02585 * 1.75;
            iArr[k] = v >= 0
              ? Math.min(0.15, 2.52e-9 * (Math.exp(Math.min(v, 0.95) / vt) - 1) + Math.max(0, v - 0.72) / 0.6)
              : -2.52e-9;
          }
        }
        return { ok: true, x, v: { SWEEP: x }, i: { DUT: iArr, __DUT_V: iArr } };
      }

      return { ok: false };
    },
  };
}
