# BARQ | بَرْق — CONTRACT v1 (the single source of truth)

> BARQ is an open, zero-install electronics laboratory that runs entirely in the browser:
> a SPICE-grade analog engine, an event-driven digital engine, live instruments, guided and
> auto-graded university experiments, bilingual Arabic/English, offline-first, with an interface
> nobody has seen before (see DESIGN.md). Audience: every engineering student and teacher who
> has no access to a real lab bench — starting with Iraqi and Arab universities, built to world standard.

Orchestrator: Claude (owns this file, DESIGN.md, `app/vendor/`, `.orchestra/`).
Changes to this contract happen ONLY through an addendum at the bottom (§99), written by the orchestrator.
If you need a change, write it to `.orchestra/requests/<owner-or-orchestrator>.md` and work around it meanwhile.

---------------------------------------------------------------------------------------------------
## 0. Hard rules (all agents)

1. **Zero external dependencies.** No npm packages, no CDN, no build step. Plain ES modules (`.js`),
   HTML, CSS, WebGL2, Canvas2D, Web Workers. Allowed vendored assets: `app/vendor/fonts/*` (IBM Plex Sans
   Arabic 300–700, JetBrains Mono variable) and `app/vendor/katex/*` (math typesetting). Nothing else.
2. **Relative imports only** (`../core/bus.js`), so the app works under any base path and from a sub-folder deploy.
3. **Engine code is pure**: everything in `app/engine/**`, `app/model/**`, `app/catalog/**`, `app/runtime/scheduler.js`
   and lab graders must run in Node 22 *and* in a Web Worker: no `window`, no `document`, no DOM.
4. **Tests**: `node --test <dir>` with `node:test` + `node:assert/strict`. Each module keeps its tests in
   `app/<module>/test/*.test.mjs`. Tests must be deterministic and finish in < 60 s per module.
5. **Honesty**: never claim a result you did not measure. Accuracy numbers on any page come only from
   `app/verify/results.json` produced by `node app/verify/run.mjs`. No fake testimonials, users, universities, stats.
6. **Ownership**: you write only inside the paths your prompt gives you (+ your `progress/`, `.orchestra/requests/`,
   `.orchestra/shots/queue/`). Reading anything is fine and encouraged.
7. **No deletion**: never `rm`, `git checkout|restore|reset|clean|stash`, never truncate a file you did not read.
   Before replacing a large file, copy it to `backup/<agent>/<name>.<HHMM>`. Never run `git` at all.
8. **Never `pkill -f`/`killall` by pattern** (your own command line contains your prompt → you kill yourself). Kill by PID.
9. Every user-visible string is bilingual (§6). Arabic is first-class, never machine-garbage: natural Modern Standard
   Arabic with correct engineering terms (مقاومة، مكثّف، ملف حثّي، ثنائي، ترانزستور، مضخّم عمليات، فرق الجهد، التيار…).
10. Performance budget: editor + flow + 2 instruments at 60 fps for a 60-part circuit on a mid laptop; the analog engine
    solves a 100-node linear circuit transient step in < 2 ms.

---------------------------------------------------------------------------------------------------
## 1. Repository layout and owners

| Path | Owner | What |
|---|---|---|
| `app/index.html`, `app/app.js`, `app/core/**` | **A01 shell** | layout, bus, store, i18n, commands, persistence, PWA, settings, file open/save |
| `app/engine/analog/**` | **A02 analog** | MNA, sparse LU, Newton, DC OP, transient, AC, DC sweep, realtime stepping |
| `app/engine/devices/**` | **A03 devices** | every analog device model + model library |
| `app/engine/digital/**` | **A04 digital** | event-driven 4-state logic engine + digital part behaviours |
| `app/catalog/**`, `app/model/**`, `app/examples/**` | **A05 model** | part catalog, document schema & ops, undo, connectivity, compile, SPICE I/O, share codec, examples |
| `app/editor/**` | **A06 editor** | schematic canvas, symbols, tools, palette, inspector |
| `app/flow/**` | **A07 flow** | WebGL2 "living circuit" overlay (current comets, voltage light, heat, LED bloom, fields) |
| `app/instruments/**` | **A08 instruments** | probe lenses + full instruments (scope, DMM, FG, PSU, Bode, logic analyzer, curve tracer) |
| `app/labs/**` | **A09 labs** | curriculum, lab runner, auto-grader, printable lab report |
| `app/verify/**`, `docs/ACCURACY.md` | **A10 verify** | analytic validation suite, integration tests, QA issues, accuracy page |
| `app/ui/**`, `site/**`, `docs/brand/**` | **A11 identity** | design tokens, UI kit, icons, logo, motion; landing site; user docs |
| `app/runtime/**` | **A12 runtime** | worker host, realtime scheduler, mixed-signal co-simulation, streams, history + Time River UI |
| `app/dev/<module>.html` | that module | a standalone harness page that mounts the module with mock data |

Progress files: `progress/A0x.md` (format §10). Each agent's runs/logs are in `.orchestra/runs/`.

---------------------------------------------------------------------------------------------------
## 2. Units, numbers, conventions

- SI units everywhere internally (V, A, Ω, F, H, s, Hz, W). Engineering notation parse/format lives in
  `app/model/units.js` (A05): `parseEng("4.7k") → 4700`, accepts `f p n u µ m k meg M G T`, `1meg`=1e6, `M`=1e6
  (BARQ deviates from SPICE: `m`=milli, `M`=mega, `meg`=mega); `formatEng(4700,'Ω') → "4.7 kΩ"`, 3 significant digits default.
- Digits are Latin (0–9) in both languages for every number and unit (engineering convention); text around them is localized.
- SPICE sign conventions: a voltage source `V p n` has V(p)−V(n)=V; its branch current is positive flowing **into p through the
  source to n**. Current source `I p n`: current flows from p **through the source** to n. Passive element current is positive
  from its first pin to its second pin through the element. Power `p = Σ v_pin·i_into_pin` (positive = absorbed/dissipated).
- Ground net is `'0'`. Every circuit without ground gets a compile error (`E_NO_GROUND`) — editor shows it nicely.

---------------------------------------------------------------------------------------------------
## 3. Part catalog (A05 implements `app/catalog/catalog.js`)

```js
export const GRID = 1;                    // world unit = one grid cell
export const catalog = { R: {...}, C: {...}, ... };
export function part(type)  → entry | undefined
export function list(category?) → entry[]
// entry:
{ type:'R', domain:'analog'|'digital'|'mixed'|'meta', category:'passive'|'sources'|'semis'|'ics'|'logic'|'io'|'meta'|'instrument',
  name:{ar:'مقاومة', en:'Resistor'}, prefix:'R',
  pins:[{id:'a', x:-2, y:0, name:{ar,en}?, digital?:true}, {id:'b', x:2, y:0}],   // integer grid offsets at rot=0
  bbox:{x:-2, y:-1, w:4, h:2},
  params:[{key:'R', kind:'number'|'enum'|'bool'|'model'|'string', unit:'Ω', default:1000, min?, max?, log?:true,
           options?:[...], label:{ar,en}, live?:true /* may change while running */ }],
  interactive?: 'toggle'|'press'|'knob'   // switches, buttons, pots, logic inputs
}
```

Minimum part set v1 (types are fixed; pins in this order; more may be added by addendum or by A05 with A03/A04/A06 notes):

| type | pins | key params | engine |
|---|---|---|---|
| `GND` | g | — | meta → node '0' |
| `VCC` | n | V=5 | meta → VDC n→0 |
| `LABEL` | n | name | meta: same name = same net |
| `R` | a b | R | R |
| `POT` | a w b | R, pos(0..1, live) | 2×R |
| `C` | a b | C, ic? | C |
| `CPOL` (electrolytic) | p n | C, ic?, vmax | C (+warning if reversed) |
| `L` | a b | L, ic?, Rs | L |
| `XFMR` | p1 p2 s1 s2 | Lp, n (turns ratio), k | coupled L |
| `VDC` | p n | V (live) | V |
| `BAT` | p n | V, Rint | V+R |
| `IDC` | p n | I (live) | I |
| `VSIN` | p n | VO, VA, f, phase, td, acmag | V(sine) |
| `VPULSE` | p n | V1 V2 TD TR TF PW PER | V(pulse) |
| `VPWL` | p n | points [[t,v]...] | V(pwl) |
| `FGEN` | p n | wave(sine/square/triangle/saw), amp, offset, f, duty (all live) | V(behavioral) |
| `E` `G` | p n cp cn | gain | VCVS / VCCS |
| `F` `H` | p n | gain, ctrl (part id of a VDC/AMMETER) | CCCS / CCVS |
| `D` | a k | model (default `1N4148`) | diode |
| `ZD` | a k | model (`1N4733A` 5.1 V) | zener |
| `LED` | a k | color(red/green/blue/yellow/white), model | diode + light output |
| `NPN` `PNP` | c b e | model (`2N2222`/`BC547` / `2N2907`/`BC557`) | BJT |
| `NMOS` `PMOS` | d g s | model (`2N7000`, `IRF540` / `BS250`) | MOSFET (body = s) |
| `OPAMP` | inp inn out | model (`ideal`,`LM741`,`TL072`,`LM358`), rails V+/V− params | behavioral op-amp |
| `SW` | a b | closed(bool, live) | switch |
| `PB` | a b | (press, live) | momentary switch |
| `SPDT` | c a b | pos(a/b, live) | 2 switches |
| `LAMP` | a b | Vr, Pr | nonlinear R + light output |
| `AMMETER` | a b | — | 0 V source, current probe |
| `TIMER555` | gnd trig out reset ctrl thr dis vcc | — | mixed behavioral (A03) |
| `AND` `OR` `NAND` `NOR` `XOR` `XNOR` | a b y | tpd, family | digital |
| `NOT` `BUF` | a y | tpd | digital |
| `DFF` | d clk q qn | tpd | digital |
| `JKFF` | j k clk q qn | tpd | digital |
| `CLOCK` | y | f, duty (live) | digital source |
| `LOGICIN` | y | value (toggle, live) | digital source |
| `LOGICOUT` | a | — | digital probe lamp |
| `SEG7` | a b c d e f g | common | digital display |
| `COUNTER4` | clk rst q0 q1 q2 q3 | tpd | digital |
| `DAC4`/`ADC4`(optional) | ... | — | mixed |

Digital `family`: `'cmos5'` (default: VOH 5, VOL 0, VIL 1.5, VIH 3.5, Rout 50 Ω, Rin 10 MΩ) or `'ttl'` / `'cmos33'`.
Digital parts are powered implicitly (no VCC pins).

---------------------------------------------------------------------------------------------------
## 4. Circuit document (A05 implements `app/model/doc.js`)

File extension `.barq` (JSON, UTF-8). Example circuits are `app/examples/<slug>.barq` + `app/examples/index.json`.

```js
{ format:'barq', version:1,
  meta:{ title:{ar,en}, description?:{ar,en}, author?:string, created:ISO, modified:ISO, tags?:[] },
  parts:[{ id:'R1', type:'R', x:10, y:4, rot:0|90|180|270, mirror:false, params:{R:1000}, label?:{dx,dy}, locked?:false }],
  wires:[{ id:'w1', points:[[x,y],[x,y],...] }],     // orthogonal polyline, integer grid coordinates
  probes:[{ id:'P1', kind:'scope'|'dmm'|'logic'|..., target:{net?:'N003', part?:'R1', pin?:'a', netB?:...}, ui:{...} }],
  sim:{ mode:'realtime', speed?:number, tstop?:number, tstep?:number },
  view?:{ x, y, zoom } }
```

**Connectivity rule (exact, A05 `app/model/connectivity.js`):** two things connect iff they share an integer grid
point: pin↔pin, pin↔wire vertex/endpoint, wire endpoint↔wire vertex, or a wire **endpoint** lying on the interior of another
wire's segment (T-junction). Two segments crossing without a shared vertex do **not** connect. `LABEL`s with equal `name`
join nets. `GND` pins all join net `'0'`.

```js
connectivity(doc) → { nets:[{ id, name?, pins:[{part, pin}], wires:[wireId], junctions:[[x,y]] }],
                      pinNet: { 'R1.a': 'N001', ... }, wireNet: { w1:'N001' } }
```
Net ids: `'0'` for ground, a `LABEL` name if present, else `N001`, `N002`… assigned deterministically (sorted by smallest pin key).

**Document ops + undo (A05 `app/model/history.js`):** all edits go through ops so undo/redo and collaboration work:
`{op:'add', item}` `{op:'remove', id}` `{op:'move', ids, dx, dy}` `{op:'set', id, path, value}` `{op:'rotate', ids}`
`{op:'batch', ops:[...]}`. `createHistory(doc)` → `{doc, apply(op), undo(), redo(), canUndo, canRedo, onChange(fn)}`.
The shell owns the single live history instance: `app.history`.

---------------------------------------------------------------------------------------------------
## 5. Compile → engines (A05 `app/model/compile.js`)

```js
compile(doc) → {
  ok, errors:[{code, msg:{ar,en}, parts?, nets?}], warnings:[...],
  nets: [...connectivity nets],
  analog: { nodes:['0','N001',...], elements:[{ id:'R1', type:'R', nodes:['N001','0'], params:{R:1000}, part:'R1' }], models:{...} },
  digital:{ signals:['N004',...], gates:[{ id:'U1', type:'NAND', inputs:['N004','N005'], outputs:['N006'], params:{tpd:10e-9} }] },
  bridges:[{ kind:'d2a', net, signal, family }, { kind:'a2d', net, signal, family }],
  partMap:{ R1:['R1'], POT1:['POT1.a','POT1.b'] }      // part → engine element ids
}
```
A net whose pins are all digital is a pure digital signal. A net that touches both analog pins and digital pins becomes
mixed: each digital **output** driving it gets a `d2a` bridge (analog element `DOUT`), each digital **input** reading it gets an
`a2d` bridge (analog element `DIN` + threshold with hysteresis evaluated by the runtime).

---------------------------------------------------------------------------------------------------
## 6. i18n (A01 `app/core/i18n.js`)

```js
import { i18n } from '../core/i18n.js';
i18n.register('editor', { ar:{ 'tool.wire':'سلك' }, en:{ 'tool.wire':'Wire' } });
i18n.t('editor:tool.wire', vars?) ; i18n.lang ('ar'|'en'); i18n.dir ('rtl'|'ltr'); i18n.set('en'); i18n.on(fn)
i18n.pick({ar,en})  // pick a bilingual object
```
Each module keeps its strings in `app/<module>/strings.js`. The UI chrome mirrors in RTL; **the schematic canvas never
mirrors** (circuits are language-independent; text labels on canvas are localized). Default language: Arabic if
`navigator.language` starts with `ar`, else English; user choice persisted.

---------------------------------------------------------------------------------------------------
## 7. Application object, bus, store (A01)

`app/app.js` builds one `app` object and passes it to every module's `mount(el, app)`:
```js
app = { bus, store, i18n, history, commands, catalog, model /* A05 exports */, session /* A12 */,
        editor /* A06 api */, flow /* A07 api */, instruments /* A08 api */, labs /* A09 api */, ui /* A11 kit */ }
```
Each UI module default-exports nothing and named-exports `mount(el, app) → api` (api may be `{}`); the shell stores it on
`app.<module>`. Modules must tolerate the absence of any other module (feature-detect: `app.flow?.…`).

**Bus** `app/core/bus.js`: `bus.on(evt, fn) → off`, `bus.once`, `bus.emit(evt, payload)`. Event names:
`doc:changed {doc, op}` · `doc:loaded {doc}` · `selection:changed {ids}` · `view:changed {x,y,zoom}` ·
`sim:status {status, t, speed}` · `sim:topology {...}` · `sim:frame {...}` · `sim:error {code, msg}` ·
`probe:attach {kind, target}` · `probe:detach {id}` · `lab:start|lab:step|lab:complete {lab, step}` ·
`ui:toast {kind:'info'|'ok'|'warn'|'error', text}` · `lang:changed {lang}` · `theme:changed {theme}` ·
`editor:hover {kind, id, net?}` · `command:run {id}`.

**Store** `app/core/store.js`: `store.get(key)`, `store.set(key, value)`, `store.sub(key, fn) → off`. Keys:
`selection` [ids] · `view` {x,y,zoom} · `sim` {status:'idle'|'running'|'paused'|'error', t, speed} · `lang` · `theme`
('night'|'day') · `symbols` ('iec'|'ansi') · `panels` {palette:true, inspector:true, deck:true, river:true, labs:false} ·
`tool` ('select'|'wire'|'place:<type>'|'probe:<kind>'|'pan').

**View transform** (shared by editor, flow, instruments): `screen = (world − view.xy) · view.zoom · 20` CSS px relative to
the stage's top-left. 1 grid unit = 20 CSS px at zoom 1. zoom ∈ [0.25, 6].

**Commands** `app.commands.register({ id, title:{ar,en}, keys?:'Mod+S', icon?, run })`, `app.commands.run(id)`;
the shell renders the command palette (Mod+K) and keyboard shortcuts from this registry.

**DOM regions** in `app/index.html` (A01 creates them; modules mount inside, never outside):
`#barq-topbar` (A01) · `#barq-palette` (A06) · `#barq-stage` → contains `#barq-ink` (A06 canvas2d), `#barq-flow`
(A07 webgl, pointer-events:none), `#barq-lenses` (A08 overlay) · `#barq-inspector` (A06) · `#barq-deck` (A08) ·
`#barq-river` (A12) · `#barq-labs` (A09 side sheet) · `#barq-modal` (A01).

**Editor API** (A06, on `app.editor`): `hitTest(sx, sy) → {kind:'part'|'pin'|'wire'|'empty', id?, pin?, net?, world:[x,y]}`,
`worldToScreen([x,y])`, `screenToWorld([sx,sy])`, `highlight(ids, {style:'pulse'|'focus', ms?})`, `select(ids)`,
`fit()`, `wireGeometry() → [{wireId, net, points}]`, `pinWorld(partId, pinId) → [x,y]`.

---------------------------------------------------------------------------------------------------
## 8. Engines

### 8.1 Analog engine API (A02 `app/engine/analog/index.js`)
```js
import { createCircuit } from './engine/analog/index.js';
const ckt = createCircuit(analogNetlist, { devices /* registry from A03 */, options });
ckt.op()                         → { ok, v:{node:V}, i:{elemId:A}, iters, method:'newton'|'gmin'|'source' }
ckt.tran({ tstop, tstep, tmax?, uic?, method?:'trap'|'bdf2'|'be' })
                                 → { ok, t:Float64Array, v:{node:Float64Array}, i:{elemId:Float64Array}, stats }
ckt.ac({ fstart, fstop, points, sweep:'dec'|'lin'|'oct' })  → { ok, f:Float64Array, v:{node:{re:Float64Array, im:Float64Array}} }
ckt.dc({ source, start, stop, step })                      → { ok, x:Float64Array, v:{...}, i:{...} }
const rt = ckt.realtime({ tmax });   // incremental transient for interactive mode
rt.advance(dtSim) → { t, ok }; rt.state() → { t, v:Float64Array(nodeOrder), i:Float64Array(elemOrder), p:Float64Array(elemOrder),
                                             pinI: Float64Array(pinOrder) }
rt.setParam(elemId, key, value)  // live change (switch, pot, source level, DOUT level) without recompiling
rt.nodeOrder, rt.elemOrder, rt.pinOrder ([elemId, pinIndex] pairs)
```
Errors are returned (`{ok:false, code:'E_SINGULAR'|'E_NO_CONVERGE'|'E_TIMESTEP', msg:{ar,en}, hint:{ar,en}, elements?}`), never thrown
to the UI. Defaults: reltol 1e-3, abstol 1e-12 A, vntol 1e-6 V, gmin 1e-12, itl 100, trapezoidal with LTE control + breakpoints.

### 8.2 Device interface (A03 implements every device against it; A02 provides the context)
```js
// app/engine/devices/index.js
export const devices = { R, C, L, K /*coupling*/, V, I, E, G, F, H, D, Q /*BJT*/, M /*MOSFET*/, OA /*op-amp*/, SW, LAMP, DOUT, DIN, ... };
export const models = { '1N4148':{kind:'D', IS:2.52e-9, N:1.752, RS:0.568, CJO:4e-12, ...}, '2N2222':{...}, ... };
// a device:
{ type:'R', pins:['a','b'], nonlinear:false, branches:0 /* extra MNA rows */, states:0 /* integration states */,
  setup(el, c)   // once: el.n = el.nodes.map(c.node); c.branch(el, k) → row; c.state(el, k) → slot
  load(el, s)    // every Newton iteration: stamp
  ac?(el, s)     // small-signal stamp at the operating point (complex)
  accept?(el, s) // after a timestep is accepted
  limit?(el, s)  // voltage limiting for nonlinear devices (use s.pnjlim / s.fetlim)
  breakpoints?(el, tstop) → number[]
  probe(el, s) → { i:[...pin currents into each pin], p }   // used for frames, flow, instruments
  set?(el, key, value)   // live parameter change
}
// stamping context `s` (A02):
s.G(i,j,g)  s.Gc(i,j,re,im)  s.I(i,cur)  s.Ic(i,re,im)  s.x(i) /* current guess, ground=0 */  s.xo(i) /* last accepted */
s.mode ('dcop'|'tran'|'ac'|'dcsweep') s.t s.dt s.method s.order s.omega s.gmin s.srcFactor s.first /* first iter */
s.integrate(el, slot, q, dqdv?) → { geq, ceq }   // companion model for a charge/flux state (trap/BDF2/BE)
s.state0(slot) s.state1(slot)   // current and previous state values
s.pnjlim(vnew, vold, vt, vcrit) s.fetlim(vnew, vold, vto) s.vt(T=300.15)
s.noncon()                      // signal "not converged yet"
```
Node index −1 = ground; `s.G` and `s.I` ignore ground automatically. A02 may write minimal R/V/I test doubles inside its own
test folder, but production devices are A03's.

### 8.3 Digital engine API (A04 `app/engine/digital/index.js`)
```js
const d = createDigital(digitalNetlist, { parts /* behaviours registry, A04 */ });
values: 0, 1, 2='X', 3='Z'
d.set(signal, value, t)   d.get(signal)   d.advanceTo(t) → [{t, signal, value}]   d.nextEventTime() → t | Infinity
d.setParam(gateId, key, v)  d.signals  d.reset()
```
Includes gates, flip-flops, counters, 7-segment decode, clock & logic-input sources, propagation delays, glitch-free
inertial delay, X-propagation. `SEG7`/`LOGICOUT` expose their display state through `d.display(id)`.

### 8.4 Runtime (A12 `app/runtime/session.js`, worker `app/runtime/worker.js`)
```js
const session = createSession(app);        // main thread; the heavy work is in a module worker
session.load(doc)  session.play()  session.pause()  session.step()  session.reset()
session.speed = number /* sim-seconds per wall-second */ | 'auto'
session.setParam(partId, key, value)       // routed to analog rt.setParam / digital setParam
session.subscribe({ kind:'v', net } | { kind:'vd', net, netB } | { kind:'i', part, pin? } | { kind:'p', part } | { kind:'d', net },
                  { maxRate?:number }) → { on(fn /* ({t:Float64Array, y:Float32Array}) */), off() }
session.analyze('op'|'ac'|'dc'|'tran', opts) → Promise<result keyed by net / part ids (not engine ids)>
session.topology  // { nets:[netId], parts:[partId], pins:[[partId,pinId]] }
session.frame     // latest frame
```
Frame (emitted as `sim:frame` at ≤ 60 Hz): `{ t, v:Float32Array(nets), pinI:Float32Array(pins), p:Float32Array(parts),
dig:Uint8Array(nets) /* 0/1/2/3 or 255 = analog */, display:{ partId: any } /* LEDs brightness 0..1, lamps, SEG7 segments, LOGICOUT */ }`.
`sim:topology` is emitted on every (re)compile with the order arrays. Mixed-signal: the scheduler advances analog and digital
in lock-step at event boundaries; `a2d` thresholds with hysteresis; `d2a` via `DOUT.set('level', 0|1)`.

---------------------------------------------------------------------------------------------------
## 9. Instruments and labs

**Instruments** (A08, `app.instruments`): `open(kind, target, opts) → id`, `close(id)`, `list()`, `measure(id) → {...}`
(scope: vpp, vrms, vavg, freq, period, duty, rise; dmm: value + unit). Kinds: `scope`, `dmm`, `fgen` (UI for FGEN parts),
`psu` (UI for VDC/BAT), `bode`, `logic`, `curve` (I–V tracer). Instrument state persists into `doc.probes`.

**Labs** (A09). A lab is a module `app/labs/catalog/<id>.js` exporting:
```js
export default { id:'rc-charging', course:{ar,en}, level:1..4, minutes:45, title:{ar,en}, summary:{ar,en},
  theory:{ar:'markdown+$katex$', en:'...'}, circuit: /* .barq doc */, 
  steps:[{ id, text:{ar,en}, do?:{ highlight:[ids], set:{part,key,value}, open:{kind,target} },
           check?:{ kind:'measure'|'analyze'|'answer'|'param', target, expect:number|{fn}, tol:{rel?, abs?}, unit } }],
  questions:[{ q:{ar,en}, answer, tol }] }
```
`app/labs/grader.js` is pure (runs in Node against the engines directly). The lab report is printable HTML (A4, RTL/LTR).

---------------------------------------------------------------------------------------------------
## 10. Progress protocol (every agent, every session)

`progress/A0x.md` is rewritten after every meaningful save:
```
# A0x <module> — updated <date -Is>
## DONE
## IN PROGRESS
## NEXT
## NOTES FOR OTHERS   (API changes, gotchas, what you need from whom)
```
A new session of the same agent starts by reading its progress file and the files on disk, then continues — never restarts.
Save work in small, complete steps (≤ ~200 unsaved lines). Run your tests often.

---------------------------------------------------------------------------------------------------
## 11. Visual verification (screenshot service on Windows)

A Windows service serves the repo root at `http://localhost:8990/` and drives a real headless Edge.
Request: write `.orchestra/shots/queue/<A0x>-<slug>.json`:
```json
{ "url": "/app/dev/editor.html?demo=1", "w": 1600, "h": 1000, "wait": 4000, "scale": 1,
  "eval": "JSON.stringify(window.__barqTest?.())", "clicks": [[800,500]], "keys": ["r"], "colorScheme": "dark" }
```
Result in ≤ ~30 s: `.orchestra/shots/out/<same-name>.png` and `<same-name>.json` = `{ ok, console:[...], errors:[...], eval }`.
Open the PNG to look at it. Use it to check your UI is beautiful, readable in Arabic and English, and has no console errors.

---------------------------------------------------------------------------------------------------
## 99. Addenda (orchestrator only)

### A1 (01:55) — answers to the first round of requests
1. **Pin transform.** world = part.xy + R(rot) · M(mirror) · pin.xy. `mirror:true` negates the local x **first**, then `rot`
   rotates **clockwise on screen** (y points down): rot 90 → (x, y) ↦ (−y, x); rot 180 → (−x, −y); rot 270 → (y, −x).
   A05 exports `pinWorld(part, pinId)` and `transformPoint(part, [x,y])` from `app/model/geometry.js`; everyone uses them
   (the editor's `app.editor.pinWorld` delegates to it).
2. **Mount table** (A01 calls exactly these; each module mounts its own sub-panels):
   `editor/index.js` → `#barq-ink` (it also mounts its palette into `#barq-palette` and inspector into `#barq-inspector`) ·
   `flow/index.js` → `#barq-flow` · `instruments/index.js` → `#barq-lenses` (it also owns `#barq-deck`) ·
   `runtime/session.js` `createSession(app)` (no DOM) and `runtime/river.js` → `#barq-river` · `labs/index.js` → `#barq-labs`.
   `#barq-ink`, `#barq-flow`, `#barq-lenses` are `<div>`s with `position:absolute; inset:0` inside `#barq-stage`; each module
   creates its own `<canvas>` inside.
3. **Store defaults:** `view {x:-24, y:-14, zoom:1}` (editor calls `fit()` on `doc:loaded`), `symbols 'iec'`, `tool 'select'`,
   `theme 'night'`, `panels` all true except `labs`. URL overrides for screenshots/testing: `?lang=ar|en`, `?theme=night|day`,
   `?example=<slug>` (A01 loads that example on start).
4. **Topology pins** = every `[partId, pinId]` of every part in document order, pins in catalog order — including meta parts
   (`VCC1.n`, `POT1.a|w|b`, `GND1.g`, `LABEL1.n`). `pinI` = current flowing **into the part** through that pin (A).
   `GND` and `LABEL` pins get `NaN` = "free terminal": the flow solver lets them absorb the net's imbalance.
5. **Frame `display[partId]`** is always an object: `{ light?:0..1, color?:'red'|'green'|'blue'|'yellow'|'white'|css,
   value?:0|1|2|3, segments?:int /* bit0=a … bit6=g, bit7=dp */, over?:{ code, msg:{ar,en} } }`.
   LED/LAMP use `light` (+`color`), LOGICOUT uses `value`, SEG7 uses `segments`, any part beyond its rating gets `over`.
6. **Share codec names:** `app/model/share.js` exports `encodeShare(doc) → string` and `decodeShare(str) → doc`.
7. **One units module:** everyone imports `app/model/units.js` (A05). No private copies (A09: replace `app/labs/units.js` by
   a re-export of `../model/units.js`).

### A2 (02:25) — running tests
Node 22 does not accept a directory for `node --test`. Use a glob: `node --test 'app/<module>/test/**/*.test.mjs'`
(quote it). Test files are named `*.test.mjs`. The orchestrator's nightly check uses exactly this command.

### A3 (03:05) — A05 hands over to A04
Account 5 ran out of quota for the week at 02:33. **A04 now owns `app/catalog/**`, `app/model/**` and `app/examples/**`** in
addition to `app/engine/digital/**`. Requests that were addressed to A05 go to `.orchestra/requests/A04.md` (A04 also reads the
open items in `.orchestra/requests/A05.md`). A05's last state is in `progress/A05.md`.

### A4 (03:45) — accounts 9 and 12 out of quota; new owners
Quota is per account and covers every model (verified), so an exhausted account is gone for the week.
- **A02 now also owns `app/runtime/**`** (session, worker, scheduler, streams, history — A12's code, 14 tests green) except
  `river.js`. Priority: the app's Play button must run the real engines on the current document and emit real `sim:frame`s.
- **A07 now also owns `app/runtime/river.js`** (Time River UI in `#barq-river`, DESIGN.md §4), built on `app/runtime/history.js`.
- **A10 now also owns `app/labs/**` and `app/dev/labs.html`** (A09 wrote 25 labs in `app/labs/catalog/` + `grader.js`; missing:
  `index.js` UI runner, KaTeX theory, `report.js`, teacher export, tests).
Requests for those paths go to the new owner's `.orchestra/requests/<ID>.md`.

### A5 (03:45 real clock) — account 11 out of quota
**A01 now also owns `app/ui/**`, `site/**`, `docs/brand/**` and `app/dev/kit.html`** (A11's design kit, logo, icons and the first
draft of the landing page). A01 is the integrator and the art director for the rest of the night.
Live accounts: 1, 2, 3, 4, 6, 7, 8, 10.

### A6 (04:45) — Arabic typography rule
**Never apply `letter-spacing` (or `font-variant: small-caps`, or `text-transform`) to Arabic text** — it breaks the cursive
joining (we saw «نـاجحة» and the spaced «بـرق» in the landing page nav). Every rule that adds tracking must be scoped to Latin
(`:lang(en)`), and `:lang(ar), [dir=rtl] { letter-spacing: 0 }` must win. The Arabic wordmark is the hand-built SVG, never
spaced text. All UI owners: check your CSS and canvas text (canvas `letterSpacing` too).

### A7 (04:45) — final stretch plan
- Until 05:50: finish and polish what you own; no large new features.
- 05:50–06:30 **stabilisation**: tests green, zero console errors on every page, progress file + module README complete,
  nothing half-written on disk. The run ends at 06:30 sharp.
