# Interactive Biomechanics Lecture & Pre-Lab Suite (CCCU)

A zero-build, zero-CDN modular suite of client-side interactive biomechanics apps built for **Canterbury Christ Church University (CCCU)** Sport & Exercise Science lectures, student phones (via slide QR codes), and Blackboard Ultra/Learn embeds.

## Live Modules
1. **Force–Time & Impulse–Momentum Explorer (CMJ)** — `apps/cmj-impulse/`
   - Core mode (4 phases: Weighing, Eccentric, Concentric, Flight) & Advanced mode (6 phases — McMahon et al., 2018)
   - Interactive presets: Textbook CMJ, Landing Tuck Trap, Weighing Error (+12 N), Threshold Sensitivity, and a bundled 1000 Hz Kistler BioWare sample trial
   - 100% browser-local CSV dropzone supporting **Kistler BioWare / MARS** and generic 2-column (`time, Fz`) exports
2. **Signal Processing & Filtering Sandbox** — `apps/signal-filtering/`
   - Real zero-lag dual-pass Butterworth filter (`filtfilt`) with Winter (2009) dual-pass cutoff correction (`f_c* = f_c / 0.802` for 4th-order)
   - Interactive Winter's residual RMS analysis with linear noise asymptote projection and one-click snap to optimal `f_c`
   - Single-pass phase-lag overlay, differentiation noise amplification (1st & 2nd derivatives), Bode magnitude response, and browser-local Kistler/generic CSV support
3. **Joint Moments & Free-Body Simulator** — `apps/joint-moments/`
   - True 1:1 scale interactive 2D Free-Body Diagram canvas + live joint moment sensitivity curve
   - Three exercise models using Winter (2009) anthropometry: **Biceps Curl** (3rd-class lever), **Back Squat** (High-Bar vs. Low-Bar Hip:Knee moment trade-off), and **Deadlift / Lifting** (L5/S1 flexion moment, erector spinae tension, and disc compression vs. 3.4 kN NIOSH limit)
4. **EMG Processing Pipeline Stepper** — `apps/emg-pipeline/`
   - Interactive 6-stage SENIAM pipeline stepper: Raw sEMG → DC Offset Removal → Zero-Lag Bandpass (20–450 Hz) → Full-Wave Rectification → Linear Envelope (Butterworth or Moving RMS) → %MVC Normalisation
   - Controllable DC offset, <5 Hz cable-sway motion artefact, and 50 Hz UK mains hum (+ optional 50 Hz notch & Advanced FFT Power Spectral Density with MDF/MNF)
5. **Projectile Motion & Release Mechanics** — `apps/projectile-mechanics/`
   - Exact analytical vacuum physics + 4th-order Runge–Kutta (RK4) aerodynamic drag comparison across Shot Put, Long Jump CoM, Basketball Free Throw, Football Kick, and Badminton Shuttlecock
   - Multi-trajectory pinning (overlay up to 3 comparison shots), one-click snap to optimal release angle, and Advanced sensitivity analysis (+5% speed vs. +5% height vs. angle)
6. **Isokinetic Dynamometry (IKD) & Torque–Velocity Explorer** — `apps/isokinetic-dynamometry/`
   - Seated knee extension/flexion angle–torque profiles across 60°/180°/300°·s⁻¹, Hill torque–velocity curve, constant-velocity load-range window, Gravity Compensation ON/OFF trap, H:Q ratios, and Sapega (1990) asymmetry thresholds
7. **Change of Direction (COD) Knee Loading & CMAS Simulator** — `apps/cod-knee-loading/`
   - Frontal-plane Free-Body Diagram showing GRF lever arm $r$ and Knee Abduction Moment ($\text{KAM} = F \cdot r$), synchronised Penultimate (PFC) vs. Final Foot Contact (FFC) braking force trace, live CMAS score, and Angle–Velocity Trade-Off
8. **Stress–Strain, Tissue Loading & MSK Injury Lab** — `apps/stress-strain-lab/`
   - Interactive tissue tester for Cortical Bone, Ligament, Tendon, and Lumbar Intervertebral Disc under Tension, Compression (Poisson lateral bulge), Shear, Bending, and Torsion — with unloading hysteresis, permanent plastic set, and Brittle Bone vs. Ductile Ligament comparison

## Quick Start (Local Preview)
Because browsers require HTTP (not `file://`) for ES modules, serve the folder with any static server:

```bash
# Option A: Python (built in on most machines)
python -m http.server 8080

# Option B: Node
npx serve .
```

Then open `http://localhost:8080/` to view the Suite Launcher.

## Run Biomechanics & Parser Unit Tests
Zero npm packages required — uses Node's built-in test runner:

```bash
node --test
```

## Deploying to GitHub Pages & Embedding in Blackboard
1. Push this repository to GitHub and enable **Settings → Pages → Deploy from branch (`main`, `/ (root)`)**.
2. Open your live GitHub Pages URL — the Launcher (`index.html`) automatically detects the hosted URL and generates:
   - Direct links (`Core`, `Advanced`, or `Projector Mode`)
   - Blackboard `<iframe>` embed snippets (with `?embed=1` automatically applied)
   - Downloadable high-resolution slide-ready QR PNGs and crisp SVGs

## Conventions (`.agents/rules/`)
Suite visual identity (CCCU navy/gold + Okabe–Ito colourblind-safe plots + Projector Mode), UK/SI biomechanical conventions, and zero-build module architecture are saved in `.agents/rules/` so every future module matches automatically.
