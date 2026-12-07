/**
 * Isokinetic Dynamometry (IKD) Biomechanics Engine
 * Models seated knee extension (Quadriceps) & knee flexion (Hamstrings) across:
 *  - Concentric & eccentric angular velocities (60, 180, 300 deg·s⁻¹)
 *  - Hill-type torque-velocity & power-velocity relationships
 *  - Initial acceleration / non-isokinetic load-range artefact
 *  - Gravitational limb + lever-arm torque compensation (ON vs OFF)
 *  - Conventional H:Q, Functional Hecc:Qcon, Work (J), Power (W), and Sapega (1990) asymmetry
 *
 * Strict SI units (N·m, J, W, deg, rad·s⁻¹). Pure ES module (zero DOM dependencies).
 */

import { GRAVITY } from './integration.js';

const DEG = Math.PI / 180;

/**
 * Hill-type torque-velocity scaling relative to isometric peak torque (v = 0).
 * Concentric (velDegS > 0): drops hyperbolically with speed.
 * Eccentric (velDegS < 0): rises ~15–22% above isometric and plateaus.
 */
export function hillVelocityFactor(velDegS) {
  if (velDegS >= 0) {
    // Classic Hill concentric decay: ~0.82 at 60 deg/s, ~0.58 at 180 deg/s, ~0.44 at 300 deg/s
    const a = 240;
    const b = 1.05;
    return (1 + 0.05) / (1 + (velDegS / a) * b);
  }
  const absV = Math.abs(velDegS);
  return 1 + 0.22 * (1 - Math.exp(-absV / 75));
}

/**
 * Sapega (1990) clinical asymmetry classification (used directly in CCCU L5/L6 IKD lectures).
 */
export function classifySapegaAsymmetry(asymPct) {
  if (asymPct < 10) {
    return { status: 'Normal (<10%)', level: 'good', note: 'Within normal bilateral variation (Sapega, 1990)' };
  }
  if (asymPct <= 20) {
    return { status: 'Possibly Abnormal (10–20%)', level: 'warn', note: 'Monitor limb deficit; review injury history (Sapega, 1990)' };
  }
  return { status: 'Probably Abnormal (>20%)', level: 'alert', note: 'Significant deficit — exceeds return-to-activity threshold (Sapega, 1990)' };
}

/**
 * Simulate a seated isokinetic knee extension/flexion test over ROM 90° -> 10° (or 10° -> 90°).
 * Angle theta = 0° at full horizontal extension, 90° at seated vertical shank.
 */
export function simulateIsokineticTest({
  bodyMassKg = 75,
  velocityDegS = 60,        // preset concentric speed (30–300 deg·s⁻¹)
  gravityCompOn = true,     // ON = true biological torque; OFF = uncorrected raw dynamometer torque
  quadStrengthFactor = 1.0, // 0.5–1.3 (e.g., ACL rehab quad deficit)
  hamStrengthFactor = 1.0,  // 0.5–1.3 (e.g., hamstring weakness)
  contralateralQuadDeficitPct = 6, // % bilateral difference for Sapega comparison
  showLoadRangeArtefact = true,
} = {}) {
  const v = Math.max(30, Math.min(300, velocityDegS));
  const omegaRadS = v * DEG;

  // Baseline isometric peak torques scaled to body mass (healthy recreationally active adult)
  const qIsoMax = 3.7 * bodyMassKg * quadStrengthFactor; // ~278 N·m for 75 kg
  const hIsoMax = 2.15 * bodyMassKg * hamStrengthFactor; // ~161 N·m for 75 kg

  // Shank + foot + lever arm gravitational torque at horizontal (0 deg): ~0.061 * m * g * 0.24 + 4.5 N·m lever
  const maxGravTorque = 0.061 * bodyMassKg * GRAVITY * 0.24 + 4.5; // ~15.3 N·m for 75 kg

  // Angle sweep from 10° (near full extension) to 90° (seated flexion) in 1° steps
  const angles = [];
  const qTrue = [];
  const qMeasured = [];
  const hTrue = [];
  const hMeasured = [];
  const hEccTrue = [];
  const gravCurve = [];

  // Acceleration / load-range window grows with preset velocity (takes more ROM to reach 300 deg/s!)
  const accelRangeDeg = showLoadRangeArtefact ? Math.min(26, 4 + 0.065 * v) : 2;
  const decelRangeDeg = showLoadRangeArtefact ? Math.min(18, 3 + 0.045 * v) : 2;

  const qVelScale = hillVelocityFactor(v);
  const hVelScale = hillVelocityFactor(v * 0.92); // hamstrings decay slightly slower
  const hEccVelScale = hillVelocityFactor(-v);

  // Peak torque angle shifts slightly later in ROM at higher velocities
  const qOptAngle = Math.max(42, 65 - 0.055 * v);
  const hOptAngle = Math.min(58, 36 + 0.05 * v);

  for (let deg = 10; deg <= 90; deg += 1) {
    angles.push(deg);
    const tGrav = maxGravTorque * Math.cos(deg * DEG);
    gravCurve.push(tGrav);

    // Smooth physiological length-tension bell across ROM [10..90]
    const qBell = Math.exp(-Math.pow((deg - qOptAngle) / 28, 2));
    const hBell = Math.exp(-Math.pow((deg - hOptAngle) / 30, 2));

    // Extension moves 90° -> 10°: start of movement is 90°, end is 10°
    const extProgress = 90 - deg; // 0 at start, 80 at end
    const extStartRamp = 1 - Math.exp(-Math.pow(extProgress / Math.max(2, accelRangeDeg * 0.65), 2));
    const extEndRamp = 1 - Math.exp(-Math.pow((deg - 10) / Math.max(2, decelRangeDeg * 0.6), 2));
    // Slight initial impact overshoot bump right as limb catches the isokinetic lever arm at high speed
    const overshoot = showLoadRangeArtefact
      ? (v / 300) * 0.12 * Math.exp(-Math.pow((extProgress - accelRangeDeg * 0.95) / 3.5, 2))
      : 0;

    const qBio = Math.max(0, qIsoMax * qVelScale * qBell * extStartRamp * extEndRamp * (1 + overshoot));

    // Flexion moves 10° -> 90°: start is 10°, end is 90°
    const flexProgress = deg - 10;
    const flexStartRamp = 1 - Math.exp(-Math.pow(flexProgress / Math.max(2, accelRangeDeg * 0.65), 2));
    const flexEndRamp = 1 - Math.exp(-Math.pow((90 - deg) / Math.max(2, decelRangeDeg * 0.6), 2));

    const hBio = Math.max(0, hIsoMax * hVelScale * hBell * flexStartRamp * flexEndRamp);
    const hEccBio = Math.max(0, hIsoMax * hEccVelScale * hBell * extStartRamp * extEndRamp);

    qTrue.push(qBio);
    hTrue.push(hBio);
    hEccTrue.push(hEccBio);

    // Without gravity compensation:
    //  - Quadriceps lifts limb UP against gravity -> measured torque is LOWER by tGrav
    //  - Hamstrings pulls limb DOWN with gravity -> measured torque is HIGHER by tGrav
    qMeasured.push(gravityCompOn ? qBio : Math.max(0, qBio - tGrav));
    hMeasured.push(gravityCompOn ? hBio : hBio + tGrav);
  }

  // Extract peaks, angle of peak torque, work (J = integral T d_theta_rad), and mean power (W)
  const summarise = (arr) => {
    let peak = -Infinity;
    let peakAngle = 60;
    let workJ = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] > peak) {
        peak = arr[i];
        peakAngle = angles[i];
      }
      if (i > 0) {
        workJ += 0.5 * (arr[i - 1] + arr[i]) * (1 * DEG);
      }
    }
    const romRad = 80 * DEG;
    const repTimeS = romRad / omegaRadS;
    const meanPowerW = workJ / repTimeS;
    return { peak, peakAngle, workJ, meanPowerW, relPeak: peak / bodyMassKg };
  };

  const quad = summarise(qMeasured);
  const quadTrueSum = summarise(qTrue);
  const ham = summarise(hMeasured);
  const hamTrueSum = summarise(hTrue);
  const hamEcc = summarise(hEccTrue);

  const hqConventional = quad.peak > 1 ? ham.peak / quad.peak : 0;
  const hqConventionalTrue = quadTrueSum.peak > 1 ? hamTrueSum.peak / quadTrueSum.peak : 0;
  const hqFunctional = quad.peak > 1 ? hamEcc.peak / quad.peak : 0;

  // Torque-velocity & Power-velocity sweep for Advanced chart (-180 to +300 deg/s)
  const tvVels = [];
  const tvQuadTorque = [];
  const tvQuadPower = [];
  for (let vel = -180; vel <= 300; vel += 15) {
    tvVels.push(vel);
    const tPeak = qIsoMax * hillVelocityFactor(vel) * 0.96;
    tvQuadTorque.push(tPeak);
    tvQuadPower.push(tPeak * (vel * DEG)); // Watts (negative during eccentric absorption)
  }

  const sapega = classifySapegaAsymmetry(contralateralQuadDeficitPct);

  return {
    angles,
    qMeasured,
    qTrue,
    hMeasured,
    hTrue,
    hEccTrue,
    gravCurve,
    loadRange: {
      extStartIsoDeg: 90 - accelRangeDeg,
      extEndIsoDeg: 10 + decelRangeDeg,
      accelRangeDeg,
    },
    metrics: {
      velocityDegS: v,
      gravityCompOn,
      maxGravTorque,
      quad,
      quadTrue: quadTrueSum,
      ham,
      hamTrue: hamTrueSum,
      hamEcc,
      hqConventional,
      hqConventionalTrue,
      hqGravityError: hqConventional - hqConventionalTrue,
      hqFunctional,
      bilateralAsymPct: contralateralQuadDeficitPct,
      sapega,
    },
    tvCurve: {
      velocities: tvVels,
      torque: tvQuadTorque,
      power: tvQuadPower,
    },
  };
}
