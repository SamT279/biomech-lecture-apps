---
description: Biomechanical physics, UK English terminology, SI units, CMJ analysis, Winter signal processing, and Predict-Reveal pedagogy conventions.
---

# Biomechanical & Pedagogical Conventions

All physics models, signal-processing routines, labels, and classroom prompts must follow these conventions so the apps align with CCCU Sport & Exercise Science lectures and lab sheets.

## 1. Language, Notation & Units
- Use **UK English** throughout UI text, labels, comments, and prompts (`centre of mass`, `analyse`, `normalise`, `artefact`, `metres`, `colour`).
- Use strict **SI units** everywhere, with unambiguous formatting: `N`, `kg`, `s`, `ms`, `m`, `cm` (only as secondary convenience alongside `m` if helpful, default `m`), `m·s⁻¹`, `m·s⁻²`, `N·s`, `N·m`, `Hz`, `deg` / `rad`.
- Default gravitational acceleration: `g = 9.81 m·s⁻²` (defined as a shared constant `GRAVITY = 9.81` in `shared/js/math/`).

## 2. Core vs. Advanced Tiering (Level 4 → MSc)
Every module supports a **Core / Advanced** toggle (`?level=core` default, `?level=advanced`):
- **Core mode (Levels 4–5 / live lectures)**: Clean conceptual visuals, core mechanical sliders, intuitive KPIs, minimal jargon.
- **Advanced mode (Levels 6 / MSc / pre-labs)**: Exposes methodological controls (thresholds, sampling rate, noise, filter order), extended phase breakdowns, secondary diagnostic plots, equations, and local CSV data loading.

## 3. Countermovement Jump (CMJ) Conventions
Aligned with Owen et al. (2014), McMahon et al. (2018), and Chavda et al. (2018):
- **Quiet weighing phase**: Default `>= 1.0 s` standing still prior to movement onset. Body weight `BW = mean(Fz)` over weighing window; body mass `m = BW / g`.
- **Movement onset threshold**: Default `BW - 5 * SD` of the weighing phase (with Advanced options to compare fixed `BW - 20 N`, `BW - 5% BW`, or manual offset so students can inspect onset sensitivity).
- **Takeoff & landing thresholds**: Default `5 * SD` of the airborne baseline (or configurable fixed `10–50 N` threshold, default `20 N` for real force-plate comparison).
- **Numerical integration**: Trapezoidal rule integrating net vertical acceleration `a(t) = (Fz(t) - BW) / m` from movement onset (with `v(t_onset) = 0`, `s(t_onset) = 0`) to obtain centre-of-mass velocity `v(t)` and displacement `s(t)`.
- **Jump height methods**:
  - Impulse–Momentum: `h_IM = v_TO^2 / (2 * g)`
  - Flight-Time: `h_FT = (g * t_flight^2) / 8`
- **Phase definitions**:
  - **Core mode (4 phases)**: Weighing, Eccentric (onset to `v = 0` at lowest CoM), Concentric (`v = 0` to takeoff), Flight (with landing visually indicated).
  - **Advanced mode (6 phases — McMahon et al., 2018)**: Weighing, Unweighting (onset to peak negative velocity, `Fz < BW`), Braking (peak negative velocity to `v = 0`, `Fz > BW` while descending), Propulsion (`v = 0` to takeoff), Flight, Landing.

## 4. Signal Processing & Filtering Conventions (Winter, 2009)
- Default low-pass filter: **Zero-lag dual-pass Butterworth** (`filtfilt`), where a 2nd-order filter applied forward and backward yields an effective 4th-order zero-phase-lag filter.
- Apply **Winter's dual-pass cutoff correction** (`C = (2^(1/n_passes) - 1)^(-1/4)`, where for 2 passes `C ≈ 1.2465`, so adjusted single-pass cutoff `fc_adj = fc * C` or equivalently `fc / 0.802`) so the effective `-3 dB` cutoff matches the user's selected `fc`.
- Residual analysis computes `RMS(raw - filtered(fc))` across a sweep of cutoff frequencies and fits the linear high-frequency noise asymptote to project back to `f = 0 Hz` for selecting optimal `fc`.

## 5. Classroom Prompt Pattern ("Predict → Reveal")
- Every module provides 3–5 curated **Lecture Presets** that instantly demonstrate a classic biomechanical concept or common lab error.
- Each preset pairs with a **"What to look for" Predict → Reveal** card: the discussion question is visible immediately on the projector, while the biomechanical explanation stays collapsed behind a **"Reveal explanation"** toggle so students commit to a prediction first.
