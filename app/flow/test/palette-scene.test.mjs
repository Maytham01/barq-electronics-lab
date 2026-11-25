import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sampleVoltageSrgb,
  srgbToHex,
  buildVoltageLutData,
  createVoltageRanger,
  sampleLedColor,
  sampleLampColor,
} from '../palette.js';
import {
  buildWireRibbonGeometry,
  buildGridStarMap,
  evaluateEffects,
  EFFECT_TYPE,
} from '../scene.js';

test('palette maps DESIGN.md exact voltage stops in night theme', () => {
  assert.equal(srgbToHex(sampleVoltageSrgb(-1, 'night')), '#8C6BFF');
  assert.equal(srgbToHex(sampleVoltageSrgb(0, 'night')), '#2B3A67');
  assert.equal(srgbToHex(sampleVoltageSrgb(0.25, 'night')), '#2FD3C6');
  assert.equal(srgbToHex(sampleVoltageSrgb(0.6, 'night')), '#F2C14E');
  assert.equal(srgbToHex(sampleVoltageSrgb(1, 'night')), '#FF6A3D');

  const lut = buildVoltageLutData();
  assert.equal(lut.length, 256 * 2 * 4);
  // First pixel night (-1V) should match #8C6BFF (140, 107, 255)
  assert.equal(lut[0], 140);
  assert.equal(lut[1], 107);
  assert.equal(lut[2], 255);
});

test('voltage ranger adapts quickly up, slowly down, and exposes legend API', () => {
  const ranger = createVoltageRanger({ defaultScale: 5 });
  ranger.update(new Float32Array([0, 12]), 0.1);
  assert.ok(ranger.scale > 10.0, `fast attack failed: ${ranger.scale}`);

  ranger.update(new Float32Array([0, 12]), 0, true);
  assert.equal(ranger.scale, 12);

  ranger.update(new Float32Array([0, 5]), 0.05);
  assert.ok(ranger.scale > 11.5, 'release should be gentle so AC waves do not pump');

  const leg = ranger.legend('night');
  assert.equal(leg.zeroV, 0);
  assert.equal(leg.unit, 'V');
  assert.ok(leg.stops.length >= 4);
  assert.equal(leg.stops[0].v, 0);
});

test('wire ribbon builder computes exact orthogonal miters and round open endcaps', () => {
  const netToIndex = new Map([['N1', 0]]);
  const mesh = buildWireRibbonGeometry(
    [{ wireId: 'w1', net: 'N1', points: [[0, 0], [4, 0], [4, 4]] }],
    netToIndex
  );
  assert.equal(mesh.numSegs, 2);
  assert.equal(mesh.segments[0].capStart, 1);
  assert.equal(mesh.segments[0].capEnd, 0);
  assert.ok(Math.abs(mesh.segments[0].miterEnd - 1) < 1e-6 || Math.abs(mesh.segments[0].miterEnd + 1) < 1e-6);
  assert.equal(mesh.segments[1].capStart, 0);
  assert.equal(mesh.segments[1].capEnd, 1);
});

test('grid star map finds integer cells within 3 cells of wires', () => {
  const netToIndex = new Map([['N1', 1]]);
  const stars = buildGridStarMap([{ net: 'N1', points: [[0, 0], [4, 0]] }], netToIndex);
  const keys = new Set(stars.map((s) => `${s.x},${s.y}`));
  assert.ok(keys.has('2,0'));
  assert.ok(keys.has('2,3'));
  assert.ok(!keys.has('2,4'));
  assert.ok(!keys.has('-4,0'));
});

test('evaluateEffects creates part glows and detects over-rating faults', () => {
  const doc = {
    parts: [
      { id: 'R1', type: 'R', x: 0, y: 0, rot: 0, params: { R: 10, Pmax: 0.25 } },
      { id: 'C1', type: 'CPOL', x: 5, y: 0, rot: 0, params: { C: 10e-6, vmax: 16 } },
      { id: 'L1', type: 'L', x: 10, y: 0, rot: 0, params: { L: 1e-3 } },
      { id: 'D1', type: 'LED', x: 15, y: 0, rot: 0, params: { color: 'green', Imax: 0.03 } },
      { id: 'X1', type: 'LAMP', x: 20, y: 0, rot: 0, params: { Pr: 1 } },
    ],
  };
  const pinNetMap = new Map([
    ['C1.p', 'N_NEG'],
    ['C1.n', '0'],
    ['D1.a', 'N_POS'],
    ['D1.k', '0'],
  ]);
  const netVoltages = new Map([['N_NEG', -4.0], ['N_POS', 3.2]]);
  const pinCurrents = new Map([['L1.a', 0.05], ['D1.a', 0.045]]);
  const partPower = new Map([['R1', 0.8], ['X1', 0.6]]);
  const ranger = createVoltageRanger();
  ranger.update([0, -4, 3.2], 0, true);

  const { effects, faults } = evaluateEffects({
    doc,
    frame: { display: { D1: 1.0, X1: 0.6 } },
    topology: null,
    pinNetMap,
    netVoltages,
    pinCurrents,
    partPower,
    junctions: [{ x: 2, y: 2, netId: 'N_POS', current: 0.05 }],
    sparks: [{ x: 1, y: 1, life: 0.8, seed: 1.2 }],
    ranger,
    theme: 'night',
    simActive: true,
    ledColorFn: sampleLedColor,
    lampColorFn: sampleLampColor,
  });

  const types = new Set(effects.map((e) => e.type));
  assert.ok(types.has(EFFECT_TYPE.RESISTOR_HEAT));
  assert.ok(types.has(EFFECT_TYPE.CAP_PLATES));
  assert.ok(types.has(EFFECT_TYPE.INDUCTOR_RINGS));
  assert.ok(types.has(EFFECT_TYPE.LED_BLOOM));
  assert.ok(types.has(EFFECT_TYPE.LAMP_WARMTH));
  assert.ok(types.has(EFFECT_TYPE.JUNCTION_PULSE));
  assert.ok(types.has(EFFECT_TYPE.FAULT_HALO));
  assert.ok(types.has(EFFECT_TYPE.SWITCH_SPARK));

  // R1 overPower, C1 reversed electrolytic, D1 overCurrentLed
  assert.equal(faults.length, 3);
  assert.ok(faults.every((f) => f.msg.ar && f.msg.en));
});

test('evaluateEffects supports both A12 string LOGICOUT display and generic frame.display.over', () => {
  const doc = {
    parts: [
      { id: 'U1', type: 'LOGICOUT', x: 4, y: 2, rot: 0 },
      { id: 'U2', type: 'LOGICOUT', x: 8, y: 2, rot: 0 },
      { id: 'Q1', type: 'NPN', x: 12, y: 2, rot: 0 },
    ],
  };
  const ranger = createVoltageRanger();
  const { effects, faults } = evaluateEffects({
    doc,
    frame: {
      display: {
        U1: { state: 1, value: '1', brightness: 1 },
        U2: { state: 2, value: 'X', brightness: 0 },
        Q1: { over: { code: 'E_OVER_TEMP', msg: { ar: 'حرارة زائدة', en: 'Over temperature' } } },
      },
    },
    topology: null,
    pinNetMap: new Map(),
    netVoltages: new Map(),
    pinCurrents: new Map(),
    partPower: new Map(),
    junctions: [],
    sparks: [],
    ranger,
    theme: 'day',
    simActive: true,
    ledColorFn: sampleLedColor,
    lampColorFn: sampleLampColor,
  });

  const logicGlows = effects.filter((e) => e.type === EFFECT_TYPE.LOGIC_GLOW);
  assert.equal(logicGlows.length, 2);
  assert.equal(logicGlows[0].aux0, 0); // 1 = crisp logic high
  assert.equal(logicGlows[1].aux0, 1); // X = uncertain pulse
  assert.equal(faults.length, 1);
  assert.equal(faults[0].partId, 'Q1');
  assert.equal(faults[0].msg.en, 'Over temperature');
});
