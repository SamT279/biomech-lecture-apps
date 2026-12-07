import { initAppShell } from '../../shared/js/app-shell.js';
import { TimeSeriesChart } from '../../shared/js/chart-canvas.js';
import { TISSUES, solveTissueLoading } from '../../shared/js/math/tissue-mechanics.js';

const PRESETS = {
  'ligament-sprain': {
    label: 'Ankle Ligament Sprain (Plastic Yield)',
    params: { tissueId: 'ligament', loadMode: 'tension', forceN: 1450, areaMm2: 45, showUnload: true, compareBoneLig: false },
    prompt: {
      question: 'This ankle ligament has been loaded just past its Yield Point (elastic limit) into the Plastic Region without completely rupturing. Look at the purple dashed unloading line: why does the athlete now suffer chronic joint laxity even after swelling subsides?',
      answer: 'Once stress exceeds Yield Strength, collagen cross-links undergo irreversible micro-failure. When the load is removed, the ligament unloads down to a non-zero Permanent Set (permanent lengthening) rather than returning to 0% strain — leaving mechanical ankle laxity and higher risk of recurrent sprains!',
    },
  },
  'bone-bending': {
    label: 'Bone Bending Fracture (Combined Load)',
    params: { tissueId: 'bone', loadMode: 'bending', forceN: 29000, areaMm2: 320, showUnload: true, compareBoneLig: false },
    prompt: {
      question: 'During a bending load (such as a tackle to the side of the tibia), look at the animated beam on the right: what two opposite axial stresses act on the top vs. bottom surfaces, and where does fracture typically initiate first in cortical bone?',
      answer: 'Bending creates TENSION on the convex outer surface, COMPRESSION on the concave inner surface, and zero axial stress along the central Neutral Axis! Because cortical bone is weaker in tension than in compression, bending fractures almost always initiate on the tensile (convex) side first.',
    },
  },
  'disc-poisson': {
    label: 'Lumbar Intervertebral Disc (Poisson Bulge)',
    params: { tissueId: 'disc', loadMode: 'compression', forceN: 3400, areaMm2: 1400, showUnload: true, compareBoneLig: false },
    prompt: {
      question: 'Under 3,400 N of spinal compression, notice how the intervertebral disc shortens vertically AND bulges outward horizontally (Poisson’s ratio ν ≈ 0.43). Why are humans ~1–2 cm shorter at night than first thing in the morning?',
      answer: 'Continuous daytime compressive loading across all 23 intervertebral discs drives axial shortening + lateral bulging (Poisson effect) combined with viscoelastic fluid creep. Overnight unloading allows the discs to rehydrate and recover height — and notice the wide purple hysteresis loop showing the disc’s shock-absorbing energy dissipation!',
    },
  },
  'tendon-ssc': {
    label: 'Achilles Tendon Resilience (SSC)',
    params: { tissueId: 'tendon', loadMode: 'tension', forceN: 3800, areaMm2: 80, showUnload: true, compareBoneLig: false },
    prompt: {
      question: 'Compare the purple unloading hysteresis loop of the Achilles Tendon (~92% resilience) against the Intervertebral Disc (~76% resilience). Why is low hysteresis essential for running economy and jumping?',
      answer: 'The area inside the hysteresis loop represents strain energy lost as heat. Tendons have low hysteresis (~8% loss), returning ~92% of stored elastic strain energy during push-off (Stretch-Shortening Cycle), whereas intervertebral discs have higher hysteresis to damp shock waves instead of bouncing them into the brain.',
    },
  },
  'bone-vs-lig': {
    label: 'Brittle Bone vs. Ductile Ligament',
    forceLevel: 'advanced',
    params: { tissueId: 'bone', loadMode: 'tension', forceN: 26000, areaMm2: 320, showUnload: false, compareBoneLig: true },
    prompt: {
      question: 'Both Cortical Bone and Ligament are plotted on the exact same stress–strain axes (matching your Slide 30 inversion-sprain case study). Why can an ankle ligament survive 10% strain during a bad landing while cortical bone fractures below 2% strain?',
      answer: 'Cortical bone has an enormous Young’s Modulus (E ≈ 17 GPa — steep slope): it supports very high stress (>140 MPa) with minimal deformation, making it strong yet BRITTLE (fails <2% strain). Ligaments have much lower stiffness (E ≈ 0.36 GPa) and a wavy collagen toe region, making them DUCTILE — absorbing deformation up to 15–17% strain before complete rupture.',
    },
  },
};

const state = {
  activePreset: 'ligament-sprain',
  params: { ...PRESETS['ligament-sprain'].params },
};

const els = {
  tissue: document.getElementById('ctrl-tissue'),
  tissueChar: document.getElementById('tissue-character'),
  modePills: Array.from(document.querySelectorAll('[data-mode]')),
  force: document.getElementById('ctrl-force'),
  valForce: document.getElementById('val-force'),
  area: document.getElementById('ctrl-area'),
  valArea: document.getElementById('val-area'),
  unload: document.getElementById('ctrl-unload'),
  compare: document.getElementById('ctrl-compare'),

  kpiStress: document.getElementById('kpi-stress'),
  kpiSfSub: document.getElementById('kpi-sf-sub'),
  kpiStrain: document.getElementById('kpi-strain'),
  kpiTransSub: document.getElementById('kpi-trans-sub'),
  kpiModulus: document.getElementById('kpi-modulus'),
  kpiRegimeTag: document.getElementById('kpi-regime-tag'),
  kpiTough: document.getElementById('kpi-tough'),
  kpiSetSub: document.getElementById('kpi-set-sub'),

  specTitle: document.getElementById('spec-title'),
  specCanvas: document.getElementById('canvas-specimen'),

  promptBadge: document.getElementById('prompt-badge'),
  promptQuestion: document.getElementById('prompt-question'),
  promptAnswer: document.getElementById('prompt-answer'),
  btnReveal: document.getElementById('btn-reveal-answer'),

  presetBtns: Array.from(document.querySelectorAll('[data-preset]')),
  btnReset: document.getElementById('btn-reset'),
};

const ssChart = new TimeSeriesChart(document.getElementById('chart-ss'));

const shell = initAppShell({
  onLevelChange: () => {
    updateAndRender();
    requestAnimationFrame(() => {
      ssChart.render();
      drawSpecimen();
    });
  },
  onProjectorChange: () => {
    requestAnimationFrame(() => {
      ssChart.render();
      drawSpecimen();
    });
  },
});

const specRO = new ResizeObserver(() => drawSpecimen());
specRO.observe(els.specCanvas.parentElement);

let latestRes = null;

function configureRangesForTissue(tissueId) {
  const t = TISSUES[tissueId] || TISSUES.ligament;
  els.force.min = '0';
  els.force.max = String(t.maxForceN);
  els.force.step = String(t.maxForceN > 10000 ? 500 : 25);

  const aMin = Math.max(10, Math.round(t.defaultAreaMm2 * 0.4));
  const aMax = Math.round(t.defaultAreaMm2 * 2.2);
  els.area.min = String(aMin);
  els.area.max = String(aMax);
  els.area.step = String(aMax > 400 ? 20 : 1);
}

function syncControls() {
  const p = state.params;
  const t = TISSUES[p.tissueId];
  configureRangesForTissue(p.tissueId);
  els.tissue.value = p.tissueId;
  els.tissueChar.textContent = t.character;
  els.modePills.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === p.loadMode)));
  els.force.value = String(p.forceN);
  els.valForce.textContent = p.forceN >= 10000 ? `${(p.forceN / 1000).toFixed(1)} kN` : `${p.forceN} N`;
  els.area.value = String(p.areaMm2);
  els.valArea.textContent = `${p.areaMm2} mm²`;
  els.unload.checked = p.showUnload;
  els.compare.checked = p.compareBoneLig;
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
  els.presetBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === state.activePreset)));
}

function applyPreset(key) {
  const preset = PRESETS[key];
  if (!preset) return;
  state.activePreset = key;
  Object.assign(state.params, preset.params);
  updatePresetButtons();
  if (preset.forceLevel && shell.state.level !== preset.forceLevel) shell.setLevel(preset.forceLevel);
  setPrompt(`What to look for · ${preset.label}`, preset.prompt.question, preset.prompt.answer);
  syncControls();
  updateAndRender();
}

function drawSpecimen() {
  if (!latestRes) return;
  const canvas = els.specCanvas;
  const parent = canvas.parentElement;
  if (!parent) return;
  const cssW = parent.clientWidth;
  const cssH = parent.clientHeight;
  if (cssW <= 0 || cssH <= 0) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cssW, cssH);

  const { tissue, loadMode, metrics } = latestRes;
  const projector = document.body.classList.contains('projector-mode');
  const fs = projector ? 13 : 11;

  // Normalised deformation fraction 0..1 relative to failure strain for crisp visual clarity
  const frac = Math.min(1, metrics.currentStrainPct / Math.max(0.5, tissue.failureStrainPct));
  const cx = cssW / 2;
  const cy = cssH / 2;
  const baseW = Math.min(200, cssW * 0.48);
  const baseH = Math.min(82, cssH * 0.29);

  // Colour reflects regime
  const fillCol = metrics.fractured
    ? 'rgba(213, 94, 0, 0.25)'
    : metrics.regime.id === 'plastic'
      ? 'rgba(230, 159, 0, 0.26)'
      : 'rgba(0, 114, 178, 0.20)';
  const strokeCol = metrics.fractured
    ? '#D55E00'
    : metrics.regime.id === 'plastic'
      ? '#B45309'
      : '#003366';

  // Draw dashed original reference box
  ctx.save();
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(cx - baseW / 2, cy - baseH / 2, baseW, baseH);
  ctx.restore();

  ctx.save();
  ctx.fillStyle = fillCol;
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = 2.6;

  if (loadMode === 'tension') {
    const curW = baseW * (1 + 0.34 * frac);
    const curH = baseH * (1 - 0.34 * tissue.poissonRatio * frac);
    ctx.fillRect(cx - curW / 2, cy - curH / 2, curW, curH);
    ctx.strokeRect(cx - curW / 2, cy - curH / 2, curW, curH);
    // Outward tension arrows
    drawForceArrow(ctx, cx - curW / 2 - 4, cy, cx - curW / 2 - 36, cy, '#D55E00');
    drawForceArrow(ctx, cx + curW / 2 + 4, cy, cx + curW / 2 + 36, cy, '#D55E00');
    label(ctx, cx, cy + baseH / 2 + 24, `Elongation +${metrics.currentStrainPct.toFixed(1)}% · Poisson narrowing ${metrics.transverseStrainPct.toFixed(1)}%`, fs, '#334155');
  } else if (loadMode === 'compression') {
    const curW = baseW * (1 - 0.30 * frac);
    const curH = baseH * (1 + 0.45 * tissue.poissonRatio * frac);
    // Bulged barrel profile (intervertebral disc Poisson bulge!)
    ctx.beginPath();
    const xL = cx - curW / 2;
    const xR = cx + curW / 2;
    const yT = cy - baseH / 2;
    const yB = cy + baseH / 2;
    const bulge = (curH - baseH) * 0.75;
    ctx.moveTo(xL, yT);
    ctx.quadraticCurveTo(cx, yT - bulge, xR, yT);
    ctx.lineTo(xR, yB);
    ctx.quadraticCurveTo(cx, yB + bulge, xL, yB);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawForceArrow(ctx, xL - 38, cy, xL - 4, cy, '#D55E00');
    drawForceArrow(ctx, xR + 38, cy, xR + 4, cy, '#D55E00');
    label(ctx, cx, cy + baseH / 2 + bulge + 22, `Shortening −${metrics.currentStrainPct.toFixed(1)}% · Lateral Poisson bulge +${Math.abs(metrics.transverseStrainPct).toFixed(1)}%`, fs, '#334155');
  } else if (loadMode === 'shear') {
    const skew = 48 * frac;
    ctx.beginPath();
    ctx.moveTo(cx - baseW / 2 + skew, cy - baseH / 2);
    ctx.lineTo(cx + baseW / 2 + skew, cy - baseH / 2);
    ctx.lineTo(cx + baseW / 2 - skew, cy + baseH / 2);
    ctx.lineTo(cx - baseW / 2 - skew, cy + baseH / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawForceArrow(ctx, cx - 30, cy - baseH / 2 - 14, cx + 38, cy - baseH / 2 - 14, '#D55E00');
    drawForceArrow(ctx, cx + 30, cy + baseH / 2 + 14, cx - 38, cy + baseH / 2 + 14, '#D55E00');
    label(ctx, cx, cy + baseH / 2 + 34, `Parallel shear forces skew angle θ (τ = P / A)`, fs, '#334155');
  } else if (loadMode === 'bending') {
    const bend = 42 * frac;
    ctx.beginPath();
    ctx.moveTo(cx - baseW / 2, cy - baseH / 2 + bend * 0.4);
    ctx.quadraticCurveTo(cx, cy - baseH / 2 - bend, cx + baseW / 2, cy - baseH / 2 + bend * 0.4);
    ctx.lineTo(cx + baseW / 2, cy + baseH / 2 + bend * 0.4);
    ctx.quadraticCurveTo(cx, cy + baseH / 2 - bend, cx - baseW / 2, cy + baseH / 2 + bend * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Neutral axis
    ctx.save();
    ctx.strokeStyle = '#009E73';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - baseW / 2, cy + bend * 0.4);
    ctx.quadraticCurveTo(cx, cy - bend, cx + baseW / 2, cy + bend * 0.4);
    ctx.stroke();
    ctx.restore();
    drawForceArrow(ctx, cx, cy + baseH / 2 + 36, cx, cy + baseH / 2 - bend + 8, '#D55E00');
    label(ctx, cx, cy - baseH / 2 - bend - 12, 'TENSION (convex — fractures first in bone)', fs, '#D55E00');
    label(ctx, cx, cy + baseH / 2 + 46, 'COMPRESSION (concave) · Green = Neutral Axis', fs, '#065F46');
  } else {
    // Torsion: twisted grid lines along shaft
    ctx.fillRect(cx - baseW / 2, cy - baseH / 2, baseW, baseH);
    ctx.strokeRect(cx - baseW / 2, cy - baseH / 2, baseW, baseH);
    ctx.save();
    ctx.strokeStyle = '#CC79A7';
    ctx.lineWidth = 2;
    for (let k = -2; k <= 2; k++) {
      const y0 = cy + (k / 2.5) * (baseH / 2);
      const y1 = cy + ((k + 1.4 * frac) / 2.5) * (baseH / 2);
      ctx.beginPath();
      ctx.moveTo(cx - baseW / 2, y0);
      ctx.lineTo(cx + baseW / 2, Math.max(cy - baseH / 2, Math.min(cy + baseH / 2, y1)));
      ctx.stroke();
    }
    ctx.restore();
    label(ctx, cx, cy + baseH / 2 + 24, 'Torsional shear stress peaks at outer cortex surface', fs, '#86198F');
  }

  // Fracture jagged crack overlay if fractured!
  if (metrics.fractured) {
    ctx.save();
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - baseH * 0.65);
    ctx.lineTo(cx + 8, cy - baseH * 0.2);
    ctx.lineTo(cx - 7, cy + baseH * 0.15);
    ctx.lineTo(cx + 6, cy + baseH * 0.65);
    ctx.stroke();
    label(ctx, cx, 22, 'RUPTURE / FRACTURE OCCURRED!', fs + 1, '#DC2626');
    ctx.restore();
  }
  ctx.restore();
  ctx.restore();
}

function drawForceArrow(ctx, x1, y1, x2, y2, color) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - 9 * Math.cos(ang - 0.5), y2 - 9 * Math.sin(ang - 0.5));
  ctx.lineTo(x2 - 9 * Math.cos(ang + 0.5), y2 - 9 * Math.sin(ang + 0.5));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function label(ctx, x, y, text, size, color) {
  ctx.save();
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function updateAndRender() {
  const p = state.params;
  const isAdvanced = shell.state.level === 'advanced';
  const res = solveTissueLoading({
    tissueId: p.tissueId,
    loadMode: p.loadMode,
    forceN: p.forceN,
    areaMm2: p.areaMm2,
  });
  latestRes = res;
  const m = res.metrics;
  const t = res.tissue;

  els.kpiStress.textContent = `${m.appliedStressMpa.toFixed(1)} MPa`;
  els.kpiSfSub.textContent = Number.isFinite(m.safetyFactor)
    ? `Ultimate: ${t.ultimateStressMpa} MPa · SF = ${m.safetyFactor.toFixed(2)}×`
    : `Ultimate: ${t.ultimateStressMpa} MPa`;

  els.kpiStrain.textContent = `${m.currentStrainPct.toFixed(2)}%`;
  els.kpiTransSub.textContent = `Poisson (ν=${t.poissonRatio}): ${m.transverseStrainPct >= 0 ? '+' : ''}${m.transverseStrainPct.toFixed(2)}%`;

  els.kpiModulus.textContent = m.effectiveModulusMpa >= 1000
    ? `${(m.effectiveModulusMpa / 1000).toFixed(1)} GPa`
    : `${m.effectiveModulusMpa.toFixed(0)} MPa`;
  els.kpiRegimeTag.className = `regime-tag regime-tag--${m.regime.level}`;
  els.kpiRegimeTag.textContent = m.regime.label;

  els.kpiTough.textContent = `${m.toughnessMjM3.toFixed(2)} MJ·m⁻³`;
  els.kpiSetSub.textContent = `Permanent set: ${m.permanentSetPct.toFixed(2)}% · Resilience: ${m.resiliencePct.toFixed(0)}%`;

  const modeName = p.loadMode.charAt(0).toUpperCase() + p.loadMode.slice(1);
  els.specTitle.textContent = `Live Specimen Deformation (${modeName} — ${t.shortName})`;

  // Stress-Strain Chart
  const series = [
    {
      name: t.shortName,
      unit: 'MPa',
      decimals: 1,
      x: res.curve.strainPct,
      y: res.curve.stressMpa,
      color: '#0072B2',
      width: 2.8,
    },
  ];

  let xMax = t.failureStrainPct * 1.12;
  let yMax = t.ultimateStressMpa * 1.18;

  if (p.showUnload && res.unload.strainPct.length > 1 && !(isAdvanced && p.compareBoneLig)) {
    series.push({
      name: 'Unloading',
      unit: 'MPa',
      decimals: 1,
      x: res.unload.strainPct,
      y: res.unload.stressMpa,
      color: '#CC79A7',
      width: 2.3,
      dash: [6, 4],
    });
  }

  if (isAdvanced && p.compareBoneLig) {
    const otherId = p.tissueId === 'bone' ? 'ligament' : 'bone';
    const otherRes = solveTissueLoading({ tissueId: otherId, loadMode: 'tension', forceN: 0, areaMm2: TISSUES[otherId].defaultAreaMm2 });
    series.push({
      name: otherRes.tissue.shortName,
      unit: 'MPa',
      decimals: 1,
      x: otherRes.curve.strainPct,
      y: otherRes.curve.stressMpa,
      color: '#009E73',
      width: 2.5,
      dash: [6, 4],
    });
    xMax = Math.max(xMax, otherRes.tissue.failureStrainPct * 1.08);
    yMax = Math.max(yMax, otherRes.tissue.ultimateStressMpa * 1.15);
  }

  const bands = !(isAdvanced && p.compareBoneLig)
    ? [
        { x0: 0, x1: t.yieldStrainPct, label: 'Elastic Region', shortLabel: 'Elastic', color: 'rgba(0, 158, 115, 0.08)', textColor: '#065F46' },
        { x0: t.yieldStrainPct, x1: t.failureStrainPct, label: 'Plastic (Permanent Set)', shortLabel: 'Plastic', color: 'rgba(230, 159, 0, 0.11)', textColor: '#92400E' },
      ]
    : [];

  const vLines = !(isAdvanced && p.compareBoneLig)
    ? [
        { x: t.yieldStrainPct, label: 'Yield', color: '#E69F00', row: 0 },
        { x: t.failureStrainPct, label: 'Failure', color: '#D55E00', row: 1 },
      ]
    : [];

  ssChart.setData({
    xDomain: [0, xMax],
    yDomain: [0, yMax],
    xLabel: 'Axial Strain, ε (%)',
    yLabel: 'Mechanical Stress, σ (MPa)',
    bands,
    vLines,
    points: [
      { x: m.currentStrainPct, y: m.currentStressMpa, color: m.fractured ? '#DC2626' : '#D55E00' },
    ],
    series,
  });

  drawSpecimen();
}

// ---------- Listeners ----------
els.tissue.addEventListener('change', () => {
  state.activePreset = null;
  updatePresetButtons();
  const id = els.tissue.value;
  state.params.tissueId = id;
  state.params.forceN = TISSUES[id].defaultForceN;
  state.params.areaMm2 = TISSUES[id].defaultAreaMm2;
  syncControls();
  updateAndRender();
});

els.modePills.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activePreset = null;
    updatePresetButtons();
    state.params.loadMode = btn.dataset.mode;
    syncControls();
    updateAndRender();
  });
});

els.force.addEventListener('input', () => {
  state.activePreset = null;
  updatePresetButtons();
  state.params.forceN = Number(els.force.value);
  syncControls();
  updateAndRender();
});

els.area.addEventListener('input', () => {
  state.activePreset = null;
  updatePresetButtons();
  state.params.areaMm2 = Number(els.area.value);
  syncControls();
  updateAndRender();
});

els.unload.addEventListener('change', () => {
  state.params.showUnload = els.unload.checked;
  updateAndRender();
});

els.compare.addEventListener('change', () => {
  state.params.compareBoneLig = els.compare.checked;
  updateAndRender();
});

els.presetBtns.forEach((b) => b.addEventListener('click', () => applyPreset(b.dataset.preset)));
els.btnReset.addEventListener('click', () => applyPreset('ligament-sprain'));
els.btnReveal.addEventListener('click', () => {
  const willShow = els.promptAnswer.hidden;
  els.promptAnswer.hidden = !willShow;
  els.btnReveal.setAttribute('aria-expanded', String(willShow));
  els.btnReveal.textContent = willShow ? 'Hide explanation' : 'Reveal explanation';
});

const initialPreset = shell.state.preset && PRESETS[shell.state.preset] ? shell.state.preset : 'ligament-sprain';
applyPreset(initialPreset);
