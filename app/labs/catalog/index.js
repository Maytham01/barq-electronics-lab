/**
 * Master catalog index for all 25 BARQ university laboratory experiments.
 */

import ohmsLaw from './ohms-law-series-parallel.js';
import kvlKcl from './kvl-kcl.js';
import divider from './voltage-current-divider.js';
import theveninNorton from './thevenin-norton.js';
import superposition from './superposition.js';
import maxPower from './max-power-transfer.js';
import rcCharging from './rc-charging.js';
import rlTransient from './rl-transient.js';

import rlcSeries from './rlc-series-resonance.js';
import rlcParallel from './rlc-parallel-resonance.js';
import rcFilters from './rc-filters-bode.js';

import diodeIv from './diode-iv.js';
import rectifierRipple from './rectifier-ripple.js';
import zenerRegulator from './zener-regulator.js';
import clippersClampers from './clippers-clampers.js';
import bjtChar from './bjt-characteristics.js';
import bjtCeAmp from './bjt-ce-amplifier.js';

import mosfetChar from './mosfet-characteristics.js';
import opampInvNoninv from './opamp-inverting-noninverting.js';
import opampIntegrator from './opamp-integrator.js';
import comparatorSchmitt from './comparator-schmitt.js';
import timer555 from './timer-555-astable.js';

import logicGates from './logic-gates-truth-tables.js';
import flipFlops from './flip-flops.js';
import counter4bit from './counter-4bit-seg7.js';

export const COURSES = [
  {
    id: 'circuits1',
    title: { ar: 'الدوائر الكهربائية ١', en: 'Electrical Circuits I' },
    code: 'EE-101',
    description: {
      ar: 'قانون أوم، كيرشوف، النظريات الخطية، والدوائر العابرة من الرتبة الأولى.',
      en: 'Ohm’s law, KVL/KCL, linear network theorems, and first-order RC/RL transients.',
    },
  },
  {
    id: 'circuits2',
    title: { ar: 'الدوائر الكهربائية ٢', en: 'Electrical Circuits II' },
    code: 'EE-201',
    description: {
      ar: 'الرنين المتوالي والمتوازي، مخطّطات بود، ومرشّحات التردد.',
      en: 'Series/parallel resonance, quality factor, Bode responses, and passive filters.',
    },
  },
  {
    id: 'electronics1',
    title: { ar: 'الإلكترونيات ١', en: 'Electronics I' },
    code: 'EC-202',
    description: {
      ar: 'الثنائي السيليكوني، المقوّمات، زينر، القصّ والإزاحة، ومكبّرات BJT.',
      en: 'PN diodes, rectifiers & ripple, Zener regulators, clippers/clampers, and BJT amplifiers.',
    },
  },
  {
    id: 'electronics2',
    title: { ar: 'الإلكترونيات ٢', en: 'Electronics II' },
    code: 'EC-301',
    description: {
      ar: 'خصائص MOSFET، دوائر مضخّم العمليات الخطية واللاخطية، والمؤقّت 555.',
      en: 'MOSFET characteristics, linear/nonlinear op-amp circuits, and 555 oscillators.',
    },
  },
  {
    id: 'digital',
    title: { ar: 'المنطق الرقمي', en: 'Digital Logic' },
    code: 'DL-102',
    description: {
      ar: 'البوابات المنطقية، جداول الحقيقة، القلّابات، والعدّادات الرقمية.',
      en: 'Boolean logic gates, truth tables, flip-flops, counters, and 7-segment displays.',
    },
  },
];

export const LABS = [
  ohmsLaw,
  kvlKcl,
  divider,
  theveninNorton,
  superposition,
  maxPower,
  rcCharging,
  rlTransient,
  rlcSeries,
  rlcParallel,
  rcFilters,
  diodeIv,
  rectifierRipple,
  zenerRegulator,
  clippersClampers,
  bjtChar,
  bjtCeAmp,
  mosfetChar,
  opampInvNoninv,
  opampIntegrator,
  comparatorSchmitt,
  timer555,
  logicGates,
  flipFlops,
  counter4bit,
];

export function getLab(id) {
  return LABS.find((l) => l.id === id) || null;
}

export function labsByCourse(courseId) {
  if (!courseId || courseId === 'all') return LABS;
  return LABS.filter((l) => l.courseId === courseId);
}
