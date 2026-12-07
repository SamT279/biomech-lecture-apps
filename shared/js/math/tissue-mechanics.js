/**
 * Musculoskeletal Tissue Mechanics: Stress–Strain, Poisson's Ratio, Yield, Toughness & Hysteresis
 * Aligned with CCCU Level 5 `Wk16-17 - Loading the MSK & Injury` (Bartlett, Nordin & Frankel, Watkins).
 *
 * Units: Force in N, Cross-sectional area in mm², Stress in MPa (N·mm⁻²), Strain in % (and dimensionless).
 * Pure ES module (zero DOM dependencies).
 */

export const TISSUES = {
  bone: {
    id: 'bone',
    name: 'Cortical Bone (Femur / Tibia)',
    shortName: 'Cortical Bone',
    modulusMpa: 17000,    // 17 GPa
    toeStrainPct: 0.0,    // linear right from 0
    yieldStrainPct: 0.72,
    ultimateStrainPct: 1.55,
    failureStrainPct: 1.9,
    yieldStressMpa: 122,
    ultimateStressMpa: 145,
    poissonRatio: 0.30,
    hysteresisFrac: 0.06,
    defaultAreaMm2: 320,
    defaultForceN: 24000,
    maxForceN: 55000,
    character: 'Hard, stiff & brittle — resists high stress with tiny strain before sudden fracture.',
  },
  ligament: {
    id: 'ligament',
    name: 'Ligament (ACL / Ankle ATFL)',
    shortName: 'Ligament',
    modulusMpa: 360,
    toeStrainPct: 2.4,    // collagen crimp uncrimping
    yieldStrainPct: 9.2,
    ultimateStrainPct: 14.5,
    failureStrainPct: 17.0,
    yieldStressMpa: 28,
    ultimateStressMpa: 38,
    poissonRatio: 0.40,
    hysteresisFrac: 0.14,
    defaultAreaMm2: 45,
    defaultForceN: 950,
    maxForceN: 2400,
    character: 'Ductile & compliant — wavy collagen toe region, tolerates large strain; yields into permanent laxity.',
  },
  tendon: {
    id: 'tendon',
    name: 'Tendon (Achilles / Patellar)',
    shortName: 'Tendon',
    modulusMpa: 1200,
    toeStrainPct: 1.8,
    yieldStrainPct: 5.5,
    ultimateStrainPct: 7.8,
    failureStrainPct: 9.0,
    yieldStressMpa: 58,
    ultimateStressMpa: 82,
    poissonRatio: 0.38,
    hysteresisFrac: 0.08,
    defaultAreaMm2: 80,
    defaultForceN: 3600,
    maxForceN: 8000,
    character: 'Strong & highly resilient (~92% elastic energy return) — ideal for SSC elastic storage.',
  },
  disc: {
    id: 'disc',
    name: 'Intervertebral Disc (Lumbar)',
    shortName: 'Lumbar Disc',
    modulusMpa: 24,
    toeStrainPct: 3.5,
    yieldStrainPct: 13.0,
    ultimateStrainPct: 19.0,
    failureStrainPct: 22.0,
    yieldStressMpa: 3.1,
    ultimateStressMpa: 4.6,
    poissonRatio: 0.43,
    hysteresisFrac: 0.24,
    defaultAreaMm2: 1400,
    defaultForceN: 3200,
    maxForceN: 8500,
    character: 'Viscoelastic shock absorber — prominent Poisson lateral bulge & high hysteresis damping under compression.',
  },
};

/**
 * Evaluate material stress (MPa) at a given strain (%) along the loading curve [0 .. failureStrainPct].
 */
export function stressAtStrain(tissue, strainPct) {
  const s = Math.max(0, strainPct);
  const { toeStrainPct, yieldStrainPct, ultimateStrainPct, failureStrainPct, yieldStressMpa, ultimateStressMpa } = tissue;

  if (s > failureStrainPct) return 0;

  // Toe + linear elastic region [0 .. yieldStrainPct]
  if (s <= yieldStrainPct) {
    if (toeStrainPct > 0 && s <= toeStrainPct) {
      // Smooth quadratic collagen uncrimping toe region matching linear slope at toeStrainPct
      const linSlope = yieldStressMpa / (yieldStrainPct - 0.5 * toeStrainPct);
      return 0.5 * linSlope * (s * s) / toeStrainPct;
    }
    if (toeStrainPct > 0) {
      const linSlope = yieldStressMpa / (yieldStrainPct - 0.5 * toeStrainPct);
      const toeEndStress = 0.5 * linSlope * toeStrainPct;
      return toeEndStress + linSlope * (s - toeStrainPct);
    }
    return (s / yieldStrainPct) * yieldStressMpa;
  }

  // Plastic strain-hardening region [yield .. ultimate]
  if (s <= ultimateStrainPct) {
    const u = (s - yieldStrainPct) / Math.max(1e-6, ultimateStrainPct - yieldStrainPct);
    return yieldStressMpa + (ultimateStressMpa - yieldStressMpa) * Math.sin(u * Math.PI * 0.5);
  }

  // Post-ultimate necking / micro-tearing [ultimate .. failure]
  const u = (s - ultimateStrainPct) / Math.max(1e-6, failureStrainPct - ultimateStrainPct);
  return ultimateStressMpa * (1 - 0.14 * u * u);
}

/**
 * Solve current mechanical state, full stress-strain loading curve, unloading hysteresis loop,
 * permanent plastic set, toughness (MJ·m⁻³), and Poisson transverse strain.
 */
export function solveTissueLoading({
  tissueId = 'ligament',
  loadMode = 'tension', // 'tension' | 'compression' | 'shear' | 'bending' | 'torsion'
  forceN = 950,
  areaMm2 = 45,
} = {}) {
  const tissue = TISSUES[tissueId] || TISSUES.ligament;
  const area = Math.max(5, areaMm2);

  // Effective stress (MPa = N / mm²) — bending & torsion amplify outer-fibre peak stress for same nominal force
  const modeMultiplier = loadMode === 'bending' ? 1.45 : loadMode === 'torsion' ? 1.3 : loadMode === 'shear' ? 1.15 : 1.0;
  const appliedStressMpa = (Math.max(0, forceN) / area) * modeMultiplier;

  // Build loading curve up to failureStrainPct
  const nPts = 140;
  const curveStrain = [];
  const curveStress = [];
  let toughnessMjM3 = 0; // Area under stress (MPa) vs strain (dimensionless) = MJ·m⁻³
  for (let i = 0; i <= nPts; i++) {
    const eps = (i / nPts) * tissue.failureStrainPct;
    const sig = stressAtStrain(tissue, eps);
    curveStrain.push(eps);
    curveStress.push(sig);
    if (i > 0) {
      const dEpsDim = (curveStrain[i] - curveStrain[i - 1]) / 100;
      toughnessMjM3 += 0.5 * (curveStress[i - 1] + curveStress[i]) * dEpsDim;
    }
  }

  // Invert curve to find current strain for appliedStressMpa
  const fractured = appliedStressMpa >= tissue.ultimateStressMpa;
  let currentStrainPct = tissue.failureStrainPct;
  let currentStressMpa = tissue.ultimateStressMpa;

  if (!fractured) {
    currentStressMpa = appliedStressMpa;
    // Search ascending segment [0 .. ultimateStrainPct]
    for (let i = 1; i <= nPts; i++) {
      if (curveStrain[i] > tissue.ultimateStrainPct) break;
      if (curveStress[i] >= appliedStressMpa) {
        const s0 = curveStress[i - 1];
        const s1 = curveStress[i];
        const frac = s1 === s0 ? 0 : (appliedStressMpa - s0) / (s1 - s0);
        currentStrainPct = curveStrain[i - 1] + frac * (curveStrain[i] - curveStrain[i - 1]);
        break;
      }
    }
  }

  // Determine behavioural regime
  let regime;
  if (fractured) {
    regime = { id: 'failure', label: 'FAILURE / RUPTURE', level: 'alert', note: 'Applied stress exceeds ultimate tissue strength!' };
  } else if (currentStrainPct > tissue.yieldStrainPct) {
    regime = { id: 'plastic', label: 'Plastic Deformation (Permanent Set)', level: 'warn', note: 'Micro-damage beyond elastic limit — tissue will not fully return to original length.' };
  } else if (tissue.toeStrainPct > 0 && currentStrainPct <= tissue.toeStrainPct) {
    regime = { id: 'toe', label: 'Toe Region (Collagen Uncrimping)', level: 'good', note: 'Low stiffness as wavy collagen fibres straighten under initial load.' };
  } else {
    regime = { id: 'elastic', label: 'Linear Elastic Region', level: 'good', note: 'Hooke’s law region — returns to original dimensions when unloaded.' };
  }

  // Unloading curve & permanent plastic set (hysteresis loop)
  const permanentSetPct =
    !fractured && currentStrainPct > tissue.yieldStrainPct
      ? (currentStrainPct - tissue.yieldStrainPct) * 0.65
      : 0;

  const unloadStrain = [];
  const unloadStress = [];
  let loadingEnergy = 0;
  let unloadingEnergy = 0;
  if (!fractured && currentStrainPct > 0.05) {
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps; // 0 = unloaded end (permanentSetPct), 1 = peak current point
      const eps = permanentSetPct + u * (currentStrainPct - permanentSetPct);
      // Slight concave sag below loading curve representing viscoelastic hysteresis energy loss
      const linSig = u * currentStressMpa;
      const hystSag = tissue.hysteresisFrac * currentStressMpa * Math.sin(Math.PI * u) * 0.7;
      const sig = Math.max(0, linSig - hystSag);
      unloadStrain.push(eps);
      unloadStress.push(sig);
      if (i > 0) {
        unloadingEnergy += 0.5 * (unloadStress[i - 1] + unloadStress[i]) * ((unloadStrain[i] - unloadStrain[i - 1]) / 100);
      }
    }
    // Loading energy up to currentStrainPct
    for (let i = 1; i <= steps; i++) {
      const e0 = ((i - 1) / steps) * currentStrainPct;
      const e1 = (i / steps) * currentStrainPct;
      loadingEnergy += 0.5 * (stressAtStrain(tissue, e0) + stressAtStrain(tissue, e1)) * ((e1 - e0) / 100);
    }
  }
  const resiliencePct = loadingEnergy > 1e-6 ? Math.min(99, (unloadingEnergy / loadingEnergy) * 100) : (1 - tissue.hysteresisFrac) * 100;

  // Transverse strain via Poisson's ratio (nu = -eps_trans / eps_axial)
  const signedAxialStrainPct = loadMode === 'compression' ? -currentStrainPct : currentStrainPct;
  const transverseStrainPct = -tissue.poissonRatio * signedAxialStrainPct;

  // Linear Young's Modulus E = d_sigma / d_epsilon (MPa)
  const effectiveModulusMpa =
    tissue.toeStrainPct > 0
      ? (tissue.yieldStressMpa / ((tissue.yieldStrainPct - 0.5 * tissue.toeStrainPct) / 100))
      : (tissue.yieldStressMpa / (tissue.yieldStrainPct / 100));

  return {
    tissue,
    loadMode,
    curve: { strainPct: curveStrain, stressMpa: curveStress },
    unload: { strainPct: unloadStrain, stressMpa: unloadStress },
    metrics: {
      appliedStressMpa,
      currentStressMpa,
      currentStrainPct,
      transverseStrainPct,
      permanentSetPct,
      effectiveModulusMpa,
      toughnessMjM3,
      resiliencePct,
      safetyFactor: appliedStressMpa > 0.01 ? tissue.ultimateStressMpa / appliedStressMpa : Infinity,
      fractured,
      regime,
    },
  };
}
