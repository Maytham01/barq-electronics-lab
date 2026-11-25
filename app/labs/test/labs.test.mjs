import test from 'node:test';
import assert from 'node:assert/strict';

import { LABS, COURSES, getLab } from '../catalog/index.js';
import { PIN_TABLE, pinPos } from '../catalog/_builder.js';
import { gradeLabHeadless, checkTolerance } from '../grader.js';

/** Pure connectivity check matching CONTRACT §4 orthogonal pin/wire endpoints. */
function checkLocalConnectivity(doc) {
  const pointKey = ([x, y]) => `${x},${y}`;

  // Collect all wire segments & vertices
  const wireSegments = [];
  for (const w of doc.wires || []) {
    for (let i = 0; i < w.points.length - 1; i++) {
      wireSegments.push([w.points[i], w.points[i + 1]]);
    }
  }

  const onSegment = ([px, py], [[ax, ay], [bx, by]]) => {
    if (ax === bx && px === ax) {
      return py >= Math.min(ay, by) && py <= Math.max(ay, by);
    }
    if (ay === by && py === ay) {
      return px >= Math.min(ax, bx) && px <= Math.max(ax, bx);
    }
    return false;
  };

  // Build union-find over all part pins and wire endpoints
  const pinCoords = [];
  for (const p of doc.parts || []) {
    const table = PIN_TABLE[p.type];
    assert.ok(table, `Known part type ${p.type} in ${doc.meta?.title?.en}`);
    for (const pinId of Object.keys(table)) {
      pinCoords.push({ key: `${p.id}.${pinId}`, pt: pinPos(p, pinId), part: p });
    }
  }

  // Every non-meta pin must touch either another pin or a wire segment
  const ptCounts = new Map();
  for (const pc of pinCoords) {
    const k = pointKey(pc.pt);
    ptCounts.set(k, (ptCounts.get(k) || 0) + 1);
  }
  for (const pc of pinCoords) {
    if (pc.part.type === 'LABEL' || pc.part.type === 'GND' || pc.part.type === 'VCC') continue;
    const touchesOtherPin = (ptCounts.get(pointKey(pc.pt)) || 0) > 1;
    const touchesWire = wireSegments.some((seg) => onSegment(pc.pt, seg));
    assert.ok(
      touchesOtherPin || touchesWire,
      `Floating/unconnected pin ${pc.key} at [${pc.pt}]`
    );
  }
}

test('curriculum: at least 24 labs covering all 5 required courses', () => {
  assert.ok(LABS.length >= 24, `Expected >= 24 labs, found ${LABS.length}`);
  assert.equal(COURSES.length, 5);
  const ids = new Set(LABS.map((l) => l.id));
  assert.equal(ids.size, LABS.length, 'Lab IDs must be unique');

  for (const c of COURSES) {
    const count = LABS.filter((l) => l.courseId === c.id).length;
    assert.ok(count >= 3, `Course ${c.id} should have >= 3 labs, got ${count}`);
  }
  assert.ok(getLab('rc-charging'));
});

test('curriculum: every lab conforms to CONTRACT §9 schema, bilingual Arabic/English, KaTeX delimiters & connected .barq circuit', () => {
  const digitalTypes = new Set(['AND', 'OR', 'NAND', 'NOR', 'XOR', 'XNOR', 'NOT', 'BUF', 'DFF', 'JKFF', 'CLOCK', 'LOGICIN', 'LOGICOUT', 'SEG7', 'COUNTER4']);

  for (const lab of LABS) {
    assert.ok(lab.id && typeof lab.id === 'string');
    assert.ok(lab.course?.ar && lab.course?.en, `${lab.id}: course ar/en`);
    assert.ok(lab.level >= 1 && lab.level <= 4, `${lab.id}: level 1..4`);
    assert.ok(lab.minutes > 0, `${lab.id}: minutes`);
    assert.ok(lab.title?.ar && lab.title?.en, `${lab.id}: title ar/en`);
    assert.ok(lab.summary?.ar && lab.summary?.en, `${lab.id}: summary ar/en`);
    assert.ok(lab.theory?.ar && lab.theory?.en, `${lab.id}: theory ar/en`);
    assert.ok(/[\u0600-\u06FF]/.test(lab.title.ar), `${lab.id}: Arabic script in title`);
    assert.ok(/[\u0600-\u06FF]/.test(lab.theory.ar), `${lab.id}: Arabic script in theory`);

    // Check balanced $$ and $ delimiters in theory
    for (const lang of ['ar', 'en']) {
      const txt = lab.theory[lang];
      const dd = (txt.match(/\$\$/g) || []).length;
      assert.equal(dd % 2, 0, `${lab.id} theory.${lang} unbalanced $$`);
      const stripped = txt.replace(/\$\$[\s\S]*?\$\$/g, '');
      const sd = (stripped.match(/\$/g) || []).length;
      assert.equal(sd % 2, 0, `${lab.id} theory.${lang} unbalanced $`);
    }

    // Circuit .barq v1 checks
    const c = lab.circuit;
    assert.equal(c.format, 'barq', `${lab.id}: format=barq`);
    assert.equal(c.version, 1, `${lab.id}: version=1`);
    assert.ok(Array.isArray(c.parts) && c.parts.length >= 2, `${lab.id}: parts`);
    assert.ok(Array.isArray(c.wires) && c.wires.length >= 1, `${lab.id}: wires`);

    const hasAnalog = c.parts.some((p) => !digitalTypes.has(p.type) && p.type !== 'LABEL' && p.type !== 'GND');
    if (hasAnalog) {
      assert.ok(c.parts.some((p) => p.type === 'GND'), `${lab.id}: analog circuit must have GND`);
    }
    checkLocalConnectivity(c);

    // Steps & checks
    assert.ok(Array.isArray(lab.steps) && lab.steps.length >= 3, `${lab.id}: >= 3 steps`);
    for (const s of lab.steps) {
      assert.ok(s.id && s.text?.ar && s.text?.en, `${lab.id}.${s.id}: text`);
      if (s.check) {
        assert.ok(['measure', 'analyze', 'answer', 'param'].includes(s.check.kind));
        assert.notEqual(s.check.expect, undefined, `${lab.id}.${s.id}: expect defined`);
        // Self-consistency: expected value passes its own tolerance check
        if (typeof s.check.expect === 'number') {
          assert.equal(
            checkTolerance(s.check.expect, s.check.expect, s.check.tol).ok,
            true,
            `${lab.id}.${s.id}: self tolerance check`
          );
        }
      }
    }

    // Discussion questions
    assert.ok(Array.isArray(lab.questions) && lab.questions.length >= 2, `${lab.id}: >= 2 questions`);
    for (const q of lab.questions) {
      assert.ok(q.q?.ar && q.q?.en, `${lab.id}: question text`);
      assert.notEqual(q.answer, undefined, `${lab.id}: question answer`);
    }
  }
});

// Attempt dynamic load of A05/A02/A03/A04 engines for live headless simulation verification
let engines = null;
try {
  const [compMod, anaMod, devMod, digMod] = await Promise.all([
    import('../../model/compile.js'),
    import('../../engine/analog/index.js'),
    import('../../engine/devices/index.js'),
    import('../../engine/digital/index.js'),
  ]);
  engines = {
    compile: compMod.compile,
    createCircuit: anaMod.createCircuit,
    devices: devMod.devices,
    createDigital: digMod.createDigital,
    parts: digMod.parts,
  };
} catch {
  engines = null;
}

test('headless simulation: verify all labs against BARQ A02/A03/A04/A05 engines', {
  skip: !engines ? 'A02/A03/A04/A05 engine modules not yet on disk' : false,
}, () => {
  for (const lab of LABS) {
    const compiled = engines.compile(lab.circuit);
    assert.equal(compiled.ok, true, `${lab.id} compile failed: ${JSON.stringify(compiled.errors)}`);
    assert.deepEqual(compiled.warnings || [], [], `${lab.id} has compile warnings: ${JSON.stringify(compiled.warnings)}`);
    const res = gradeLabHeadless(lab, engines);
    assert.equal(res.skipped, undefined, `${lab.id}: ${res.reason}`);
    assert.equal(res.ok, true, `${lab.id} failed headless simulation: ${JSON.stringify(res.steps.filter((s) => !s.ok))}`);
  }
});
