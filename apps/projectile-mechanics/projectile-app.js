import { initAppShell, showToast } from '../../shared/js/app-shell.js';
import { TimeSeriesChart } from '../../shared/js/chart-canvas.js';
import {
  solveProjectileVacuum,
  solveProjectileDrag,
  findOptimalAngleDeg,
  computeReleaseSensitivity,
} from '../../shared/js/math/projectile.js';

const PIN_COLOURS = ['#009E73', '#E69F00', '#CC79A7'];

const PRESETS = {
  shotput: {
    label: 'Shot Put (Elevated Release)',
    params: { speedMs: 13.5, angleDeg: 45.0, releaseHeightM: 2.1, landingHeightM: 0.0, useDrag: false, massKg: 7.26, dragCoeff: 0.47, areaCm2: 113 },
    prompt: {
      question: 'Many textbooks say "45° always gives maximum range." Here a shot putter releases at 2.10 m above ground — pin this 45° shot, then click "Snap to Optimal θ". Why is the true optimum ~42° instead of 45°, and why do elite shot putters actually release even lower (~37–39°)?',
      answer: 'Because the shot starts 2.10 m above landing height (Δh > 0), extra flight time is already built in — so investing slightly more of v₀ into horizontal velocity (θ_opt ≈ 42.1°) beats 45°. In real throwing, elite athletes release even lower (~37–39°) because human shoulder/chest anatomy generates HIGHER release speed at shallower angles, and range scales with v₀²!',
    },
  },
  longjump: {
    label: 'Long Jump CoM Trajectory',
    params: { speedMs: 9.4, angleDeg: 22.0, releaseHeightM: 1.05, landingHeightM: 0.55, useDrag: false, massKg: 75.0, dragCoeff: 0.9, areaCm2: 400 },
    prompt: {
      question: 'Physics predicts an optimal takeoff angle of ~43° for a fixed 9.4 m·s⁻¹ CoM takeoff speed. So why do Olympic long jumpers take off at ~20–24° instead?',
      answer: 'A sprinter approaches at ~10 m·s⁻¹ horizontally. Trying to redirect that speed upward to 43° during a 120 ms foot contact requires massive vertical braking impulse, slashing total takeoff speed v₀! Keeping a flatter ~22° takeoff preserves horizontal sprint velocity — and because range scales with v₀², speed outweighs optimal angle.',
    },
  },
  basketball: {
    label: 'Basketball Free Throw',
    params: { speedMs: 7.4, angleDeg: 52.0, releaseHeightM: 2.15, landingHeightM: 3.05, useDrag: false, massKg: 0.62, dragCoeff: 0.5, areaCm2: 452 },
    prompt: {
      question: 'Here the target hoop sits ABOVE release height (3.05 m vs. 2.15 m, Δh = −0.90 m) at 4.57 m horizontal distance. Notice the optimal minimum-speed angle is ABOVE 45° — why do coaches also favour an entry angle around 45–52°?',
      answer: 'Because the rim is a flat horizontal circle (45 cm diameter) while the ball is 24 cm wide, a steeper entry angle opens a larger effective "target area" through the hoop — whereas a flat <35° shot shrinks the margin for error dramatically. Switch to Advanced mode to inspect the landing height and entry angle!',
    },
  },
  football: {
    label: 'Football Goal Kick (Drag vs. Vacuum)',
    params: { speedMs: 26.0, angleDeg: 38.0, releaseHeightM: 0.1, landingHeightM: 0.0, useDrag: true, massKg: 0.43, dragCoeff: 0.25, areaCm2: 380 },
    prompt: {
      question: 'Compare the blue dashed Vacuum parabola against the red solid Air Drag trajectory for a 26 m·s⁻¹ football kick. Why does air drag make the trajectory asymmetric (steeper descent than ascent) and lower the optimal kick angle below 45°?',
      answer: 'Aerodynamic drag opposes velocity continuously (F_drag ∝ v²), bleeding away horizontal speed throughout flight so the ball drops more steeply on the way down. Because longer hang time gives air drag more time to decelerate the ball, optimal range shifts down to ~37–40° instead of 45°.',
    },
  },
  shuttlecock: {
    label: 'Badminton Shuttlecock Clear',
    params: { speedMs: 42.0, angleDeg: 35.0, releaseHeightM: 2.3, landingHeightM: 0.0, useDrag: true, massKg: 0.005, dragCoeff: 0.65, areaCm2: 34 },
    prompt: {
      question: 'A 5 g shuttlecock leaves the racket at 42 m·s⁻¹ (~150 km/h!). Before clicking Reveal: in a vacuum it would fly ~175 m — roughly how far does it actually travel with air drag?',
      answer: 'Only ~12–14 metres — less than 10% of the vacuum range! Because drag acceleration scales with (C_d · A) / m, the feather skirt’s huge area-to-mass ratio decelerates the shuttle rapidly until it reaches a slow terminal velocity (~6.7 m·s⁻¹) and drops almost vertically onto the baseline.',
    },
  },
};

const state = {
  activePreset: 'shotput',
  params: { ...PRESETS.shotput.params },
  pins: [],
};

const els = {
  speed: document.getElementById('ctrl-speed'),
  angle: document.getElementById('ctrl-angle'),
  h0: document.getElementById('ctrl-h0'),
  drag: document.getElementById('ctrl-drag'),
  hland: document.getElementById('ctrl-hland'),
  mass: document.getElementById('ctrl-mass'),
  cd: document.getElementById('ctrl-cd'),
  area: document.getElementById('ctrl-area'),

  valSpeed: document.getElementById('val-speed'),
  valAngle: document.getElementById('val-angle'),
  valH0: document.getElementById('val-h0'),
  valHland: document.getElementById('val-hland'),
  valMass: document.getElementById('val-mass'),
  valCd: document.getElementById('val-cd'),
  valArea: document.getElementById('val-area'),

  kpiRangeLbl: document.getElementById('kpi-range-lbl'),
  kpiRange: document.getElementById('kpi-range'),
  kpiRangeSub: document.getElementById('kpi-range-sub'),
  kpiOpt: document.getElementById('kpi-opt'),
  kpiOptSub: document.getElementById('kpi-opt-sub'),
  kpiApex: document.getElementById('kpi-apex'),
  kpiFlightSub: document.getElementById('kpi-flight-sub'),
  kpiImpact: document.getElementById('kpi-impact'),
  kpiImpactSub: document.getElementById('kpi-impact-sub'),

  legendDrag: document.getElementById('legend-drag'),
  pinnedList: document.getElementById('pinned-list'),
  sensBody: document.getElementById('sens-body'),

  promptBadge: document.getElementById('prompt-badge'),
  promptQuestion: document.getElementById('prompt-question'),
  promptAnswer: document.getElementById('prompt-answer'),
  btnReveal: document.getElementById('btn-reveal-answer'),

  btnSnapOpt: document.getElementById('btn-snap-opt'),
  btnPin: document.getElementById('btn-pin'),
  btnClearPins: document.getElementById('btn-clear-pins'),
  btnReset: document.getElementById('btn-reset'),
  presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
};

const trajChart = new TimeSeriesChart(document.getElementById('chart-traj'));
const angleSweepChart = new TimeSeriesChart(document.getElementById('chart-angle-sweep'));

const shell = initAppShell({
  onLevelChange: () => {
    updateAndRender();
    requestAnimationFrame(() => {
      trajChart.render();
      angleSweepChart.render();
    });
  },
  onProjectorChange: () => {
    requestAnimationFrame(() => {
      trajChart.render();
      angleSweepChart.render();
    });
  },
});

function getSolverParams() {
  const p = state.params;
  return {
    speedMs: p.speedMs,
    angleDeg: p.angleDeg,
    releaseHeightM: p.releaseHeightM,
    landingHeightM: p.landingHeightM,
    massKg: p.massKg,
    dragCoeff: p.dragCoeff,
    areaM2: p.areaCm2 / 10000,
  };
}

function syncControls() {
  const p = state.params;
  els.speed.value = String(p.speedMs);
  els.valSpeed.textContent = `${p.speedMs.toFixed(1)} m·s⁻¹`;
  els.angle.value = String(p.angleDeg);
  els.valAngle.textContent = `${p.angleDeg.toFixed(1)}°`;
  els.h0.value = String(p.releaseHeightM);
  els.valH0.textContent = `${p.releaseHeightM.toFixed(2)} m`;
  els.drag.checked = p.useDrag;

  els.hland.value = String(p.landingHeightM);
  els.valHland.textContent = `${p.landingHeightM.toFixed(2)} m`;
  els.mass.value = String(p.massKg);
  els.valMass.textContent = p.massKg < 0.1 ? `${(p.massKg * 1000).toFixed(0)} g` : `${p.massKg.toFixed(2)} kg`;
  els.cd.value = String(p.dragCoeff);
  els.valCd.textContent = p.dragCoeff.toFixed(2);
  els.area.value = String(p.areaCm2);
  els.valArea.textContent = `${p.areaCm2} cm²`;
}

function renderPinChips() {
  els.pinnedList.innerHTML = state.pins
    .map(
      (pin) =>
        `<span class="pinned-chip"><span class="pinned-dot" style="background:${pin.color};"></span>${pin.label} (${pin.rangeM.toFixed(2)} m)</span>`
    )
    .join('');
}

function setPrompt(badge, q, a) {
  els.promptBadge.textContent = badge;
  els.promptQuestion.textContent = q;
  els.promptAnswer.textContent = a;
  els.promptAnswer.hidden = true;
  els.btnReveal.setAttribute('aria-expanded', 'false');
  els.btnReveal.textContent = 'Reveal explanation';
}

function updatePresetButtons() {
  els.presetBtns.forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.preset === state.activePreset));
  });
}

function applyPreset(key) {
  const preset = PRESETS[key];
  if (!preset) return;
  state.activePreset = key;
  state.pins = [];
  Object.assign(state.params, preset.params);
  updatePresetButtons();
  setPrompt(`What to look for · ${preset.label}`, preset.prompt.question, preset.prompt.answer);
  syncControls();
  renderPinChips();
  updateAndRender();
}

function updateAndRender() {
  const p = state.params;
  const sp = getSolverParams();
  const isAdvanced = shell.state.level === 'advanced';

  const vac = solveProjectileVacuum(sp);
  const drag = p.useDrag ? solveProjectileDrag(sp) : null;
  const primary = drag || vac;
  const optAngle = findOptimalAngleDeg(sp, p.useDrag);

  // KPIs
  els.kpiRangeLbl.textContent = p.useDrag ? 'Horizontal Range (Air Drag)' : 'Horizontal Range (Vacuum)';
  els.kpiRange.textContent = `${primary.rangeM.toFixed(2)} m`;
  if (drag) {
    const lossPct = vac.rangeM > 0 ? ((vac.rangeM - drag.rangeM) / vac.rangeM) * 100 : 0;
    els.kpiRangeSub.textContent = `Vacuum: ${vac.rangeM.toFixed(2)} m (−${lossPct.toFixed(1)}% drag loss)`;
  } else {
    els.kpiRangeSub.textContent = `Δh = ${(p.releaseHeightM - p.landingHeightM).toFixed(2)} m`;
  }

  els.kpiOpt.textContent = `${optAngle.toFixed(1)}°`;
  const dh = p.releaseHeightM - p.landingHeightM;
  els.kpiOptSub.textContent = p.useDrag
    ? 'Shifted lower by air drag'
    : dh > 0.02
      ? 'Below 45° because h₀ > h_land'
      : dh < -0.02
        ? 'Above 45° because target > h₀'
        : 'Exactly 45.0° on level ground';

  els.kpiApex.textContent = `${primary.apexHeightM.toFixed(2)} m`;
  els.kpiFlightSub.textContent = `Flight time: ${primary.flightTime.toFixed(2)} s`;

  els.kpiImpact.textContent = `${primary.impactSpeedMs.toFixed(1)} m·s⁻¹`;
  els.kpiImpactSub.textContent = `Entry angle: ${primary.impactAngleDeg.toFixed(1)}°`;

  els.legendDrag.hidden = !p.useDrag;

  // Build trajectory chart series
  const series = [];
  for (const pin of state.pins) {
    series.push({
      name: pin.label,
      unit: 'm',
      decimals: 2,
      x: pin.x,
      y: pin.y,
      color: pin.color,
      width: 2.0,
      dash: [4, 4],
    });
  }

  if (p.useDrag) {
    series.push({
      name: 'Vacuum',
      unit: 'm',
      decimals: 2,
      x: vac.x,
      y: vac.y,
      color: '#0072B2',
      width: 2.0,
      dash: [6, 4],
    });
    series.push({
      name: 'With Drag',
      unit: 'm',
      decimals: 2,
      x: drag.x,
      y: drag.y,
      color: '#D55E00',
      width: 2.8,
    });
  } else {
    series.push({
      name: 'Trajectory',
      unit: 'm',
      decimals: 2,
      x: vac.x,
      y: vac.y,
      color: '#0072B2',
      width: 2.8,
    });
  }

  // Smart X/Y domain bounds (don't let extreme shuttlecock vacuum blow out the drag view too much)
  let maxX = primary.rangeM;
  let maxY = primary.apexHeightM;
  for (const pin of state.pins) {
    maxX = Math.max(maxX, pin.rangeM);
    maxY = Math.max(maxY, pin.apexHeightM);
  }
  if (p.useDrag) {
    // Cap vacuum display window to at most 2.4× drag range so shuttlecock curve stays crystal clear
    maxX = Math.max(maxX, Math.min(vac.rangeM, Math.max(primary.rangeM * 2.4, 25)));
    maxY = Math.max(maxY, Math.min(vac.apexHeightM, Math.max(primary.apexHeightM * 1.8, 12)));
  }

  const hLines = [];
  if (p.landingHeightM > 0.01) {
    hLines.push({
      y: p.landingHeightM,
      label: `Landing / Target (${p.landingHeightM.toFixed(2)} m)`,
      color: '#009E73',
      dash: [5, 4],
      align: 'right',
    });
  }

  const vLines = [];
  if (state.activePreset === 'basketball') {
    vLines.push({ x: 4.57, label: 'Hoop (4.57 m)', color: '#D55E00', row: 0 });
  }

  trajChart.setData({
    xDomain: [0, Math.max(5, maxX * 1.1)],
    yDomain: [0, Math.max(3, maxY * 1.18)],
    xLabel: 'Horizontal Distance, x (m)',
    yLabel: 'Vertical Height, y (m)',
    hLines,
    vLines,
    points: [
      { x: 0, y: p.releaseHeightM, color: '#003366' },
      { x: primary.apexX, y: primary.apexHeightM, color: '#E69F00' },
      { x: primary.rangeM, y: p.landingHeightM, color: p.useDrag ? '#D55E00' : '#0072B2' },
    ],
    series,
  });

  if (isAdvanced) {
    const angles = [];
    const ranges = [];
    for (let a = 10; a <= 75; a += 1.5) {
      const r = p.useDrag
        ? solveProjectileDrag({ ...sp, angleDeg: a, dt: 0.005 }).rangeM
        : solveProjectileVacuum({ ...sp, angleDeg: a }).rangeM;
      angles.push(a);
      ranges.push(r);
    }
    const rMax = Math.max(5, ...ranges) * 1.15;
    angleSweepChart.setData({
      xDomain: [10, 75],
      yDomain: [0, rMax],
      xLabel: 'Release Angle, θ (deg)',
      yLabel: 'Horizontal Range (m)',
      vLines: [
        { x: optAngle, label: `Opt ${optAngle.toFixed(1)}°`, color: '#009E73', row: 0 },
        { x: p.angleDeg, label: `θ ${p.angleDeg.toFixed(1)}°`, color: '#D55E00', row: 1 },
      ],
      points: [{ x: p.angleDeg, y: primary.rangeM, color: '#D55E00' }],
      series: [{ name: 'Range', unit: 'm', decimals: 2, x: angles, y: ranges, color: '#0072B2', width: 2.5 }],
    });

    const sens = computeReleaseSensitivity(sp, p.useDrag);
    els.sensBody.innerHTML = [
      ['+5% Release Speed (v₀)', `+${sens.deltaSpeedM.toFixed(2)} m`, `+${sens.deltaSpeedPct.toFixed(1)}%`],
      ['+5% Release Height (h₀)', `+${sens.deltaHeightM.toFixed(2)} m`, `+${sens.deltaHeightPct.toFixed(1)}%`],
      [`Shift θ → Optimal (${sens.optAngleDeg.toFixed(1)}°)`, `+${Math.max(0, sens.deltaOptAngleM).toFixed(2)} m`, `+${Math.max(0, sens.deltaOptAnglePct).toFixed(1)}%`],
    ]
      .map(([name, m, pct]) => `<tr><td><strong>${name}</strong></td><td class="num">${m}</td><td class="num">${pct}</td></tr>`)
      .join('');
  }
}

// ---------- Event Listeners ----------
function bindSlider(el, setter) {
  el.addEventListener('input', () => {
    setter(Number(el.value));
    syncControls();
    updateAndRender();
  });
}

bindSlider(els.speed, (v) => { state.params.speedMs = v; });
bindSlider(els.angle, (v) => { state.params.angleDeg = v; });
bindSlider(els.h0, (v) => { state.params.releaseHeightM = v; });
bindSlider(els.hland, (v) => { state.params.landingHeightM = v; });
bindSlider(els.mass, (v) => { state.params.massKg = v; });
bindSlider(els.cd, (v) => { state.params.dragCoeff = v; });
bindSlider(els.area, (v) => { state.params.areaCm2 = v; });

els.drag.addEventListener('change', () => {
  state.params.useDrag = els.drag.checked;
  updateAndRender();
});

els.btnSnapOpt.addEventListener('click', () => {
  const opt = findOptimalAngleDeg(getSolverParams(), state.params.useDrag);
  state.params.angleDeg = Number(opt.toFixed(1));
  syncControls();
  updateAndRender();
  showToast(`Snapped to optimal angle ${state.params.angleDeg.toFixed(1)}°`);
});

els.btnPin.addEventListener('click', () => {
  const sp = getSolverParams();
  const res = state.params.useDrag ? solveProjectileDrag(sp) : solveProjectileVacuum(sp);
  if (state.pins.length >= 3) state.pins.shift();
  const color = PIN_COLOURS[state.pins.length % PIN_COLOURS.length];
  state.pins.push({
    label: `v=${state.params.speedMs} · ${state.params.angleDeg.toFixed(0)}°${state.params.useDrag ? ' (drag)' : ''}`,
    x: res.x,
    y: res.y,
    rangeM: res.rangeM,
    apexHeightM: res.apexHeightM,
    color,
  });
  renderPinChips();
  updateAndRender();
  showToast('Pinned trajectory for comparison');
});

els.btnClearPins.addEventListener('click', () => {
  state.pins = [];
  renderPinChips();
  updateAndRender();
});

els.presetBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
});
els.btnReset.addEventListener('click', () => applyPreset('shotput'));

els.btnReveal.addEventListener('click', () => {
  const willShow = els.promptAnswer.hidden;
  els.promptAnswer.hidden = !willShow;
  els.btnReveal.setAttribute('aria-expanded', String(willShow));
  els.btnReveal.textContent = willShow ? 'Hide explanation' : 'Reveal explanation';
});

const initialPreset = shell.state.preset && PRESETS[shell.state.preset] ? shell.state.preset : 'shotput';
applyPreset(initialPreset);
