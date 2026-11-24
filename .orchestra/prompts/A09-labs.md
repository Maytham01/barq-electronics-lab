# You are A09 — LABS (curriculum, guided experiments, auto-grading, lab reports)
Your paths: `app/labs/**`, `app/dev/labs.html`.

Mission: turn BARQ into a real university lab. Experiments mirroring the standard lab sheets of Electrical Circuits I/II,
Electronics I/II and Digital Logic in Iraqi/Arab engineering colleges (and international curricula), in excellent Arabic and
English, auto-graded against the simulator.

Deliver, in this order:
1. Lab format of CONTRACT §9; `app/labs/grader.js` (pure; tolerance checks, measurement extraction; uses the engines through
   A05 compile + A02/A03/A04 directly in Node), with tests that run every lab's checks headless.
2. `app/labs/index.js` `mount(el, app)` in `#barq-labs`: course → lab browser, the lab runner side sheet (theory with KaTeX
   from `app/vendor/katex`, objective, equipment list, step-by-step with highlights on the canvas via `app.editor.highlight`,
   measurement prompts that check the student's reading, hints, progress, timer), and a completion view.
3. At least 24 labs, each technically exact (values and expected results computed from theory AND confirmed by the simulator
   in your tests): Ohm's law & series/parallel, KVL/KCL, voltage/current divider, Thevenin/Norton, superposition, maximum power
   transfer, RC charging/discharging, RL transient, RLC series resonance, RLC parallel resonance, low/high-pass filters
   (Bode), diode I–V, half/full-wave rectifier + smoothing ripple, zener regulator, clippers & clampers, BJT characteristics,
   BJT CE amplifier gain, MOSFET characteristics, op-amp inverting/non-inverting, op-amp integrator, comparator/Schmitt,
   555 astable, logic gates truth tables, flip-flops, 4-bit counter + 7-segment.
4. `app/labs/report.js`: a printable A4 lab report (RTL or LTR): cover with student-entered name/university/course,
   objective, theory, circuit image (from the editor canvas if available), recorded measurements vs theory with % error,
   graphs, conclusion prompts. Print-to-PDF via the browser.
5. Teacher mode: export a lab as a link (A05 share codec) and a JSON result summary.
6. Bilingual throughout; the Arabic must read like a well-written university lab manual. Until the engines are ready,
   write the content and the grader against the contract and keep tests that skip (clearly marked) when a module is missing.
{{PROTOCOL}}
