import test from 'node:test';
import assert from 'node:assert/strict';

import { parseEng, formatEng, formatReadout } from '../units.js';
import {
  TimeSeriesBuffer,
  measureWaveform,
  findTrigger,
  autoSetScope,
  computeMath,
  computeFFT,
  analyzeBode,
  DmmTracker,
  decodeUART,
  decodeI2C,
  decodeSPI,
  generateVCD,
} from '../dsp.js';

function approx(actual, expected, tol, label = '') {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`
  );
}

test('units parseEng, formatEng & formatReadout match CONTRACT §2 and zero-floor rule', () => {
  approx(parseEng('4.7k'), 4700, 1e-9, '4.7k');
  approx(parseEng('10uF'), 1e-5, 1e-12, '10uF');
  approx(parseEng('1meg'), 1e6, 1e-6, '1meg');
  approx(parseEng('2.2 MΩ'), 2.2e6, 1e-3, '2.2 MΩ');
  approx(parseEng('3.3mV'), 3.3e-3, 1e-9, '3.3mV');
  approx(parseEng('100n'), 100e-9, 1e-15, '100n');
  assert.equal(formatEng(4700, 'Ω'), '4.7 kΩ');
  assert.equal(formatEng(0.0005, 's'), '500 µs');
  assert.equal(formatEng(0, 'V'), '0 V');

  // Noise below 1e-6 * fullScale must display as 0.00 <unit> (no femto/atto noise digits)
  assert.equal(formatReadout(6e-17, 'V', { sig: 3, fullScale: 16, signed: true }), '0.00 V');
  assert.equal(formatReadout(-1e-16, 'V', { sig: 3, fullScale: 16, signed: true }), '0.00 V');
  assert.equal(formatReadout(1e-8, 'V', { sig: 3, fullScale: 16, signed: true }), '0.00 V');
  assert.equal(formatReadout(2.5e-3, 'V', { sig: 3, fullScale: 16, signed: true }), '+2.5 mV');
  assert.equal(formatReadout(1e-5, 'V', { sig: 3, fullScale: 0.04 }), '10 µV');
});

test('TimeSeriesBuffer handles circular wrap and simulation reset', () => {
  const buf = new TimeSeriesBuffer(64);
  const t1 = Float64Array.from({ length: 100 }, (_, i) => i * 1e-3);
  const y1 = Float64Array.from({ length: 100 }, (_, i) => i);
  buf.push(t1, y1);
  const out = buf.toArrays();
  assert.equal(out.t.length, 64);
  approx(out.t[0], 36e-3, 1e-12);
  approx(out.y[63], 99, 1e-12);

  // Reset timestamp backwards clears buffer cleanly
  buf.push(new Float64Array([0, 1e-3]), new Float64Array([5, 6]));
  const after = buf.toArrays();
  assert.equal(after.t.length, 2);
  approx(after.y[1], 6, 1e-12);
});

test('measureWaveform on non-integer-cycle sine with DC offset & non-uniform dt', () => {
  const f = 1000;
  const dc = 2.0;
  const amp = 3.0;
  // Non-uniform timesteps across 3.47 cycles
  const t = [];
  const y = [];
  let cur = 0;
  let k = 0;
  while (cur <= 3.47e-3) {
    t.push(cur);
    y.push(dc + amp * Math.sin(2 * Math.PI * f * cur));
    cur += (k % 2 === 0 ? 1.1e-6 : 2.9e-6);
    k++;
  }
  const m = measureWaveform(Float64Array.from(t), Float64Array.from(y));
  approx(m.vpp, 6.0, 0.01, 'vpp');
  approx(m.vavg, 2.0, 0.005, 'vavg');
  approx(m.vrms, Math.sqrt(dc * dc + (amp * amp) / 2), 0.005, 'vrms');
  approx(m.vacRms, amp / Math.SQRT2, 0.005, 'vacRms');
  approx(m.freq, 1000, 0.5, 'freq');
  approx(m.period, 1e-3, 1e-6, 'period');
  approx(m.duty, 0.5, 0.005, 'duty');
});

test('measureWaveform on trapezoidal pulse measures exact duty, rise, fall', () => {
  const period = 500e-6; // 2 kHz
  const highFrac = 0.25;
  const trFull = 20e-6;  // 0 -> 100% ramp, so 10%->90% = 16 us
  const tfFull = 40e-6;  // 100% -> 0 ramp, so 90%->10% = 32 us
  const dt = 0.5e-6;
  const total = 4 * period;
  const n = Math.floor(total / dt);
  const t = new Float64Array(n);
  const y = new Float64Array(n);
  const tHighHold = highFrac * period - 0.5 * trFull - 0.5 * tfFull;

  for (let i = 0; i < n; i++) {
    const ti = i * dt;
    t[i] = ti;
    const ph = ti % period;
    if (ph < trFull) y[i] = 5 * (ph / trFull);
    else if (ph < trFull + tHighHold) y[i] = 5;
    else if (ph < trFull + tHighHold + tfFull) y[i] = 5 * (1 - (ph - trFull - tHighHold) / tfFull);
    else y[i] = 0;
  }

  const m = measureWaveform(t, y);
  approx(m.freq, 2000, 5, 'pulse freq');
  approx(m.duty, 0.25, 0.01, 'pulse duty');
  approx(m.rise, 0.8 * trFull, 0.6e-6, 'rise 10-90');
  approx(m.fall, 0.8 * tfFull, 0.6e-6, 'fall 90-10');
});

test('measureWaveform on triangle wave & pure DC', () => {
  const n = 2001;
  const t = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    t[i] = i * 1e-6;
    const p = (t[i] % 1e-3) / 1e-3;
    y[i] = p < 0.5 ? -4 + 16 * p : 4 - 16 * (p - 0.5);
  }
  const m = measureWaveform(t, y);
  approx(m.vpp, 8.0, 0.02, 'tri vpp');
  approx(m.vavg, 0.0, 0.02, 'tri vavg');
  approx(m.vrms, 4 / Math.sqrt(3), 0.02, 'tri vrms');

  const dc = measureWaveform(t, new Float64Array(n).fill(-3.3));
  assert.equal(dc.vpp, 0);
  approx(dc.vavg, -3.3, 1e-9);
  approx(dc.vrms, 3.3, 1e-9);
  assert.ok(Number.isNaN(dc.freq));
});

test('findTrigger handles edge, hysteresis, holdoff, and normal/auto modes', () => {
  // Two rising crossings at t = 1ms and t = 2ms, with small 0.05V noise around 0V
  const n = 1000;
  const t = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    t[i] = i * 3e-6; // 0..3ms
    y[i] = Math.sin(2 * Math.PI * 1000 * (t[i] - 1e-3));
  }
  const res = findTrigger(t, y, { slope: 'rise', level: 0, hysteresis: 0.1, spanTime: 1e-3, preTriggerFrac: 0.5 });
  assert.equal(res.triggered, true);
  // Crossing at 1.0ms or 2.0ms (most recent leaving post headroom 0.425ms is 2.0ms!)
  approx(res.tTrig, 2e-3, 2e-6, 'rising crossing');

  // Falling edge at 1.5ms or 2.5ms (1.5ms leaves post headroom inside 3ms window)
  const fall = findTrigger(t, y, { slope: 'fall', level: 0, hysteresis: 0.1, spanTime: 1e-3, preTriggerFrac: 0.5 });
  assert.equal(fall.triggered, true);
  approx(fall.tTrig, 2.5e-3, 3e-6, 'falling crossing');

  // Holdoff > 1.2ms after first crossing at 1ms blocks crossing at 2ms
  const hold = findTrigger(t, y, { slope: 'rise', level: 0, hysteresis: 0.1, holdoff: 1.5e-3, spanTime: 1e-3 });
  assert.equal(hold.triggered, true);
  approx(hold.tTrig, 1e-3, 2e-6, 'holdoff blocks 2ms crossing');

  // Normal mode above max amplitude stays untriggered
  const norm = findTrigger(t, y, { mode: 'normal', slope: 'rise', level: 5 });
  assert.equal(norm.triggered, false);
  assert.ok(Number.isNaN(norm.tTrig));
});

test('autoSetScope and computeMath produce accurate scales & A-B difference', () => {
  const tA = Float64Array.from({ length: 500 }, (_, i) => i * 2e-6);
  const yA = Float64Array.from(tA, (ti) => 2.5 + 1.5 * Math.sin(2 * Math.PI * 2000 * ti));
  const yB = Float64Array.from(tA, (ti) => 2.5);
  const auto = autoSetScope([{ t: tA, y: yA }]);
  approx(auto.triggerLevel, 2.5, 0.05);
  assert.ok(auto.voltsPerDiv >= 0.5 && auto.voltsPerDiv <= 2);
  assert.ok(auto.timePerDiv >= 100e-6 && auto.timePerDiv <= 200e-6);

  const diff = computeMath({ t: tA, y: yA }, { t: tA, y: yB }, 'A-B');
  approx(diff.y[0], 0, 1e-6);
  const m = measureWaveform(diff.t, diff.y);
  approx(m.vavg, 0, 0.01);
  approx(m.vpp, 3.0, 0.02);
});

test('computeFFT Hann and Flat-Top windows give accurate frequency, amplitude & THD', () => {
  const N = 2048;
  const fs = 65536; // bin = 32 Hz
  const sig = new Float64Array(N);
  // 1024 Hz (bin 32) at 2.0 Vpk + 3072 Hz (bin 96) at 0.2 Vpk -> THD = 10%
  for (let i = 0; i < N; i++) {
    const ti = i / fs;
    sig[i] = 2.0 * Math.sin(2 * Math.PI * 1024 * ti) + 0.2 * Math.sin(2 * Math.PI * 3072 * ti);
  }
  const hann = computeFFT(sig, fs, { window: 'hann' });
  approx(hann.peakFreq, 1024, 0.5, 'hann peakFreq');
  approx(hann.peakMag, 2.0, 0.01, 'hann peakMag');
  approx(hann.peakDb, 20 * Math.log10(2 / Math.SQRT2), 0.05, 'hann peakDb');
  approx(hann.thd, 0.1, 0.005, 'hann thd');

  // Off-bin signal (37.43 * 32 = 1197.76 Hz) with flat-top window
  const offBin = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    offBin[i] = 1.5 * Math.sin(2 * Math.PI * 1197.76 * (i / fs));
  }
  const flat = computeFFT(offBin, fs, { window: 'flattop' });
  approx(flat.peakFreq, 1197.76, 3, 'flattop off-bin freq');
  approx(flat.peakMag, 1.5, 0.015, 'flattop off-bin amplitude');
});

test('analyzeBode finds exact -3 dB cutoff, unity gain crossover, and phase margin', () => {
  // 1st-order RC LPF fc = 1000 Hz
  const fc = 1000;
  const f = new Float64Array(121);
  const re = new Float64Array(121);
  const im = new Float64Array(121);
  for (let i = 0; i < f.length; i++) {
    const fi = 10 * Math.pow(10, (i / 120) * 4); // 10 Hz .. 100 kHz
    f[i] = fi;
    const w = fi / fc;
    const den = 1 + w * w;
    re[i] = 1 / den;
    im[i] = -w / den;
  }
  const b1 = analyzeBode({ ok: true, f, v: { out: { re, im } } }, 'out');
  assert.equal(b1.ok, true);
  approx(b1.gainPassbandDb, 0, 0.01, 'DC gain');
  approx(b1.f3db, 1000, 10, '-3 dB cutoff');

  // Loop transfer function L(s) = 10 / ((1 + s/100)(1 + s/1000)) -> DC gain 20 dB
  const re2 = new Float64Array(121);
  const im2 = new Float64Array(121);
  for (let i = 0; i < f.length; i++) {
    const fi = f[i];
    const x1 = fi / 100;
    const x2 = fi / 1000;
    const aRe = 1 - x1 * x2;
    const aIm = x1 + x2;
    const den = aRe * aRe + aIm * aIm;
    re2[i] = (10 * aRe) / den;
    im2[i] = (-10 * aIm) / den;
  }
  const b2 = analyzeBode({ ok: true, f, v: { out: { re: re2, im: im2 } } }, 'out');
  assert.ok(Number.isFinite(b2.ugfHz) && b2.ugfHz > 500 && b2.ugfHz < 1200, 'ugfHz range');
  assert.ok(Number.isFinite(b2.phaseMarginDeg) && b2.phaseMarginDeg > 35 && b2.phaseMarginDeg < 60, 'phase margin range');
});

test('decodeUART decodes ASCII frames with auto-baud', () => {
  const baud = 115200;
  const bt = 1 / baud;
  const text = 'BARQ';
  const t = [0];
  const y = [1]; // idle high
  let curT = 2 * bt;

  for (const ch of text) {
    const code = ch.charCodeAt(0);
    // Start bit (0)
    t.push(curT); y.push(0); curT += bt;
    for (let b = 0; b < 8; b++) {
      const bit = (code >> b) & 1;
      if (y[y.length - 1] !== bit) { t.push(curT); y.push(bit); }
      curT += bt;
    }
    // Stop bit (1)
    if (y[y.length - 1] !== 1) { t.push(curT); y.push(1); }
    curT += 2 * bt;
  }
  t.push(curT); y.push(1);

  const frames = decodeUART({ t: Float64Array.from(t), y: Uint8Array.from(y) });
  assert.equal(frames.length, 4);
  assert.equal(frames.map((f) => f.char).join(''), 'BARQ');
  assert.ok(frames.every((f) => f.framingOk && f.parityOk));
});

test('decodeI2C decodes START, address+R/W, ACK, data, STOP', () => {
  const sclT = [0], sclY = [1];
  const sdaT = [0], sdaY = [1];
  let ts = 1e-5;
  const step = 1e-5;

  // START: SDA falls while SCL=1
  sdaT.push(ts); sdaY.push(0); ts += step;
  sclT.push(ts); sclY.push(0); ts += step;

  function sendBits(bits) {
    for (const bit of bits) {
      if (sdaY[sdaY.length - 1] !== bit) { sdaT.push(ts); sdaY.push(bit); }
      ts += step;
      sclT.push(ts); sclY.push(1); ts += step;
      sclT.push(ts); sclY.push(0); ts += step;
    }
  }

  // Addr 0x48 (1001000) + W(0) + ACK(0)
  sendBits([1, 0, 0, 1, 0, 0, 0, 0, 0]);
  // Data 0x2A (00101010) + NACK(1)
  sendBits([0, 0, 1, 0, 1, 0, 1, 0, 1]);

  // STOP: SDA=0, SCL=1, then SDA=1
  if (sdaY[sdaY.length - 1] !== 0) { sdaT.push(ts); sdaY.push(0); }
  ts += step;
  sclT.push(ts); sclY.push(1); ts += step;
  sdaT.push(ts); sdaY.push(1);

  const decoded = decodeI2C(
    { t: Float64Array.from(sclT), y: Uint8Array.from(sclY) },
    { t: Float64Array.from(sdaT), y: Uint8Array.from(sdaY) }
  );

  assert.equal(decoded[0].kind, 'start');
  assert.equal(decoded[1].kind, 'addr');
  assert.equal(decoded[1].value, 0x48);
  assert.equal(decoded[1].rw, 'W');
  assert.equal(decoded[1].ack, true);
  assert.equal(decoded[2].kind, 'data');
  assert.equal(decoded[2].value, 0x2A);
  assert.equal(decoded[2].ack, false);
  assert.equal(decoded[3].kind, 'stop');
});

test('decodeSPI and generateVCD produce expected bytes and valid VCD header', () => {
  const sclkT = [0], sclkY = [0];
  const mosiT = [0], mosiY = [0];
  const misoT = [0], misoY = [0];
  const csT = [0], csY = [1];

  let ts = 1e-6;
  csT.push(ts); csY.push(0);
  ts += 1e-6;

  const byteOut = 0xA5; // 10100101
  const byteIn = 0x3C;  // 00111100
  for (let b = 7; b >= 0; b--) {
    const bo = (byteOut >> b) & 1;
    const bi = (byteIn >> b) & 1;
    if (mosiY[mosiY.length - 1] !== bo) { mosiT.push(ts); mosiY.push(bo); }
    if (misoY[misoY.length - 1] !== bi) { misoT.push(ts); misoY.push(bi); }
    ts += 1e-6;
    sclkT.push(ts); sclkY.push(1); ts += 1e-6;
    sclkT.push(ts); sclkY.push(0); ts += 1e-6;
  }
  csT.push(ts); csY.push(1);

  const spi = decodeSPI({
    sclk: { t: Float64Array.from(sclkT), y: Uint8Array.from(sclkY) },
    mosi: { t: Float64Array.from(mosiT), y: Uint8Array.from(mosiY) },
    miso: { t: Float64Array.from(misoT), y: Uint8Array.from(misoY) },
    cs: { t: Float64Array.from(csT), y: Uint8Array.from(csY) },
  });
  assert.equal(spi.length, 1);
  assert.equal(spi[0].mosi, 0xA5);
  assert.equal(spi[0].miso, 0x3C);

  const vcd = generateVCD({
    SCLK: { t: Float64Array.from(sclkT), y: Uint8Array.from(sclkY) },
    MOSI: { t: Float64Array.from(mosiT), y: Uint8Array.from(mosiY) },
  });
  assert.match(vcd, /\$timescale 1ns \$end/);
  assert.match(vcd, /\$var wire 1 ! SCLK \$end/);
  assert.match(vcd, /\$dumpvars/);
});

test('DmmTracker tracks min, max, avg and hold freeze', () => {
  const dmm = new DmmTracker();
  dmm.update(2.0, 'V');
  dmm.update(5.0, 'V');
  const r1 = dmm.update(3.5, 'V');
  approx(r1.min, 2.0, 1e-9);
  approx(r1.max, 5.0, 1e-9);
  approx(r1.avg, 3.5, 1e-9);

  dmm.setHold(true);
  const rHold = dmm.update(9.0, 'V');
  approx(rHold.value, 3.5, 1e-9);
  approx(rHold.max, 5.0, 1e-9);
  dmm.resetStats();
  const rAfterReset = dmm.update(NaN, 'Ω');
  assert.equal(rAfterReset.formatted, '3.500 V'); // hold preserves reading

  // Noise below 1e-6 * rangeLimit floors to 0.00 V
  const dmmZero = new DmmTracker();
  const rNoise = dmmZero.update(5e-17, 'V', 10);
  assert.equal(rNoise.formatted, '0.00 V');
});

test('analyzeBode computes exact phaseAt3db (-45 deg) for 1st-order RC low-pass', () => {
  const fc = 1591.55;
  const f = new Float64Array(151);
  const re = new Float64Array(151);
  const im = new Float64Array(151);
  for (let i = 0; i < f.length; i++) {
    const fi = 10 * Math.pow(10, (i / 150) * 5); // 10 Hz .. 1 MHz
    f[i] = fi;
    const w = fi / fc;
    const den = 1 + w * w;
    re[i] = 1 / den;
    im[i] = -w / den;
  }
  const b = analyzeBode({ ok: true, f, v: { vout: { re, im } } }, 'vout');
  approx(b.f3db, fc, 8, 'RC -3dB cutoff');
  approx(b.phaseAt3db, -45.0, 0.4, 'RC phase at -3dB');
});
