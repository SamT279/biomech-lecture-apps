---
description: Visual identity, CCCU styling, accessibility, colourblind-safe plotting, and Projector Mode conventions for all biomechanics lecture apps.
---

# Visual Design, Accessibility & Projector Mode Rules

Every module in this suite must follow these visual and accessibility standards so the entire collection feels cohesive on lecture-theatre projectors, student phones, and Blackboard iframes.

## 1. Theme & Brand Palette (Light-First Scientific)
- Always design **light-first** (`#F8FAFC` page background, `#FFFFFF` cards/plot surfaces, `#0F172A` primary ink, `#475569` secondary ink, `#CBD5E1` subtle borders) for maximum legibility under lecture-theatre room lighting.
- Use subtle **Canterbury Christ Church University (CCCU)** brand accents for chrome, active buttons, and focus states:
  - CCCU Navy primary: `#003366` (hover `#002244`, soft tint `#E8F0F8`)
  - CCCU Gold accent: `#C59B27` (dark accessible text gold `#8A6800`, soft tint `#FDF6E3`)
- Reuse CSS custom properties from `shared/css/tokens.css` and `shared/css/base.css` rather than hard-coding colours.

## 2. Colourblind-Safe Data Series (Okabe–Ito)
Never rely on red vs. green alone to distinguish curves, thresholds, or phases. Use the Okabe–Ito palette paired with distinct stroke patterns (solid / dashed / dotted) and direct labels:
- Series 1 (Primary signal, e.g., $F_z$, raw signal): `#0072B2` (Deep Blue, solid)
- Series 2 (Secondary / filtered / velocity): `#D55E00` (Vermilion, solid or dashed)
- Series 3 (Reference / displacement / positive impulse): `#009E73` (Bluish Green, solid/shaded)
- Series 4 (Highlight / warning / flight-time): `#E69F00` (Amber/Orange, dashed)
- Series 5 (Auxiliary / threshold / neutral): `#CC79A7` (Reddish Purple, dotted)
- Neutral reference lines (e.g., BW, zero line): `#334155` (dashed)
- Phase shading bands: translucent (`alpha` 0.08–0.15) with crisp top-edge labels and vertical boundary markers.

## 3. Projector Mode (`body.projector-mode` / `?mode=projector`)
Every app must support the shared **Projector Mode** toggle in its top bar:
- Increases base typography scale (`--font-scale: 1.25`) and KPI readout sizes so students in the back row of a lecture theatre can read values effortlessly.
- Increases plot stroke widths (`2.5–3.5 px`) and canvas axis/label font sizes (`14–16 px` logical pixels).
- Provides a quick collapse/expand control for the sidebar or stacks secondary explanation cards beneath the main plot canvas so the visual fills the projector width.

## 4. Mobile & Blackboard Iframe Responsiveness
- Single-column touch-friendly layout below `900px` width; sliders must have generous hit targets (`>= 36 px` touch height) and show live numeric values with SI units.
- When loaded with `?embed=1` (or automatically detected inside an `<iframe>`), hide redundant outer navigation breadcrumbs while keeping the Core/Advanced toggle, Projector toggle, and "Open full screen" link accessible.
- Minimum WCAG AA contrast (`>= 4.5:1` for body text, `>= 3:1` for large text and graphical elements); full keyboard focus visibility (`:focus-visible`) on all interactive controls.
