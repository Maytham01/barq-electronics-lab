# BARQ — DESIGN LANGUAGE v1  «مرصد الشحنة · The Observatory of Charge»

Every circuit simulator on Earth looks like either a 1998 CAD tool or a toy. BARQ looks like neither.
Our metaphor: **electricity is light, and the circuit is a sky chart.** The student does not "run a simulation";
they *observe* charge moving, the way the astronomers of Baghdad's House of Wisdom observed the sky with the astrolabe.
The heritage is a quiet undertone (geometry, brass, engraving, precision) — never kitsch, never wallpaper, never clichés
(no domes, no lanterns, no camels, no generic "arabesque backgrounds", no neon cyberpunk, no glassmorphism-by-default).

The test of every screen: *a professor would trust it, a student would screenshot it, a designer would not recognise
where it was copied from — because it was not.*

---------------------------------------------------------------------------------------------------
## 1. Two skies (themes)

**Night chart** (default) — deep ink sky. **Day chart** — engraved on warm paper, like a printed star atlas / engineering
drawing. Same metaphor, same layout, both first-class (switch with a soft "sunrise" cross-fade, 600 ms).

Tokens (A11 owns the final values in `app/ui/theme.css`; these are the starting truth):
```
--sky-0  #070A12   (night canvas)          day: #F4EFE4 (paper)
--sky-1  #0C1120   (panels)                day: #EDE6D6
--sky-2  #141B2E   (raised)                day: #E3DAC6
--ink    #E9E4D8   (primary text)          day: #1B1A17
--ink-2  #A9A69C   (secondary)             day: #5B574D
--brass  #C8A15A   (engraving, part strokes, focus)   day: #8A6424
--brass-2 #E6C887
--line   rgba(233,228,216,.10)  (hairlines)        day: rgba(27,26,23,.12)
Voltage light (perceptual, colour-blind safe, the signature): 
  negative  #8C6BFF (violet) ← 0 V #2B3A67 (cold indigo, almost unlit) → #2FD3C6 (teal) → #F2C14E (gold) → #FF6A3D (ember) positive
Current comets: warm white core #FFF6E0 with a tail tinted by the wire's voltage colour.
Heat (power dissipation): ember glow #FF6A3D → #FFB36B, never pure red.
Status: ok #57D9A3, warn #F2C14E, error #FF5D73, info #7FB3FF.
```
Typography: **IBM Plex Sans Arabic** (300–700; covers Latin too) for all UI text in both languages;
**JetBrains Mono** for every number, unit, readout and netlist. Numbers are tabular, Latin digits. Generous letter-spacing on
small caps labels (+0.06em). Type scale 12 / 13 / 15 / 18 / 24 / 34 / 56. Arabic line-height 1.7, Latin 1.5.

---------------------------------------------------------------------------------------------------
## 2. The canvas is the sky (A06 ink + A07 flow)

- **Grid of stars**: no graph-paper lines. The grid is a field of tiny dots (1 px, --line). Near an energised net the dots
  within ~3 cells faintly brighten with the net's voltage colour — *the sky lights up around live charge.* (A07)
- **Engraved parts**: symbols are precise line-art in brass (1.5 px at zoom 1, crisp at every zoom, hairline details),
  IEC by default, ANSI optional. Pin ends are small open circles that fill when connected. Reference designators and values
  in JetBrains Mono, small, ink-2. Selected parts get a brass "astrolabe ring" — a thin circle with fine tick marks that rotates
  slowly (8 s/turn) around the part, not a rectangle.
- **Wires**: when the sim is idle, ink hairlines. When running, each wire is painted with its voltage light (A07) and
  carries **current comets**: small bright particles with soft tails flowing in the direction of conventional current;
  density ∝ |I| (log-scaled), speed ∝ log|I|; zero current = no comets, the wire just glows its voltage. Junction dots pulse
  softly when current splits.
- **Components come alive**: resistors glow ember in proportion to power (P/Pmax); capacitors show charge as luminous
  plates whose brightness tracks |V|; inductors show faint concentric field rings breathing with |I|; LEDs emit real coloured
  bloom proportional to forward current; lamps warm from dull orange to white; switches snap with a tiny spark; a part beyond
  its rating (e.g. reversed electrolytic, over-current LED) flickers with an error-coloured halo and a tooltip explains why.
- **No mirroring** in RTL. The canvas is a sky, not a sentence.

## 3. Instruments are lenses (A08)

The signature interaction. You don't drag a box onto a toolbar; you **drop a lens onto the sky**:
- A **probe lens** is a circular glass disc (Ø ~180 px) with a thin needle that you place on any wire. Inside the disc: the
  live waveform of that net. Its **bezel ring is the control**: scroll/drag the outer ring to change volts/div, the inner ring
  to change time/div — like an astrolabe's rete. Tick marks on the bezel are real scale marks.
- The **DMM** is a crescent gauge that hugs a part, showing the value in large mono digits, with a sweeping arc needle.
- Pin a lens (double-click) and it flies down to the **Observatory Deck** (bottom), unfolding into a full, rectangular,
  professional instrument: 4-channel scope with triggers, cursors, measurements, FFT, XY; function generator; PSU; Bode
  plotter; logic analyzer; I–V curve tracer. The fly animation is a 450 ms spring along a curved path.
- Traces use the voltage-light palette per channel (CH1 teal, CH2 gold, CH3 violet, CH4 ember), drawn with additive glow on
  night and with crisp ink on day.

## 4. The Time River (A12)

A slim ribbon along the bottom edge: the circuit's history as a flowing band whose thickness is total power and whose colour
is the dominant node voltage over time. A brass cursor rides it while running. Drag back in time to **replay** — the whole
sky (comets, glows, lens traces) rewinds to that instant. Markers show events (switch toggled, lab step reached).

## 5. Chrome (A01 shell + A11 kit)

- Top bar = a thin "horizon": logo mark, document title (editable), sim transport (play/pause/step/reset + speed dial as a
  small rotary knob), language (ع / EN), theme (moon/sun), command palette (Mod+K).
- Palette (start side): parts shown as engraved glyph tiles in categories with bilingual names; search accepts Arabic and
  English ("مقاومة", "res", "R"). Drag onto the sky or press a key.
- Inspector (end side): parameters with engineering-notation inputs, unit-aware scrub (drag on a value to change it
  logarithmically), live values from the running sim next to each pin.
- Panels are flat, quiet, thin brass hairline borders, 10 px radius, no heavy shadows, no blur by default. Hover = brightness,
  focus = brass ring. Motion: spring physics (stiffness 260, damping 26), 120–450 ms, always interruptible, `prefers-reduced-motion`
  respected (comets become static glow, rings stop).
- Empty states are beautiful (a single engraved figure + one sentence + one action). Errors are kind and specific, in both
  languages, and point at the culprit on the canvas.

## 6. Identity (A11)

- Mark: an original glyph uniting a lightning stroke with the geometry of an astrolabe — must read at 16 px and on a poster.
  Arabic wordmark «بَرْق» hand-built from geometric strokes (not a font), Latin wordmark "BARQ" in widely-spaced caps.
- Landing site (`site/`): one cinematic page whose hero is a *live, real* BARQ circuit (an LED blinker or RC filter) running
  in the night sky with comets — no video, no fake screenshot. Then: what BARQ is, the lens instruments, the labs, accuracy
  (numbers from verify/results.json only), offline/free/open, both languages.

## 7. Anti-patterns (instant rejection)

Purple-gradient SaaS heroes · glass cards everywhere · emoji as icons · stock illustrations · default browser form controls ·
any font other than the two above · mirrored circuits · Arabic text in a Latin-only font · fake data or fake testimonials ·
skeuomorphic bench equipment photos · anything that looks like Falstad, Tinkercad, Multisim, LTspice, Proteus or EveryCircuit.
