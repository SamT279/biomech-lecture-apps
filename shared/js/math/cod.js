/**
 * Change of Direction (COD) Knee Loading & CMAS Biomechanics Model
 * Aligned with Donelon et al. (2020), Jones & Donelon (2017), Dos Santos et al. (2019).
 * Computes:
 *  - Frontal-plane geometry at Final Foot Contact (FFC)
 *  - Exact GRF vector moment arm r_knee -> Knee Abduction Moment (KAM = F * r)
 *  - Penultimate Foot Contact (PFC) vs. Final Foot Contact (FFC) AP braking force traces
 *  - Deterministic Cutting Movement Assessment Score (CMAS, 0–11) & ACL risk tier
 *  - Angle–Velocity Trade-Off curve across 30°–180° cuts
 *
 * Strict SI units (N, N·m, N·m·kg⁻¹, m, m·s⁻¹). Pure ES module.
 */

import { GRAVITY } from './integration.js';

const DEG = Math.PI / 180;

/**
 * Solve frontal-plane COD mechanics at Final Foot Contact (cutting toward -x,
 * so the plant foot sits to the right at +x relative to the pelvis/CoM).
 */
export function solveCodMechanics({
  bodyMassKg = 72,
  approachSpeedMs = 5.2,     // 3.0–7.0 m·s⁻¹
  cutAngleDeg = 90,          // 45–180 deg
  pfcBrakingShare = 0.45,    // fraction of total braking done in penultimate step (0.15–0.65)
  footPlantWidthM = 0.34,    // lateral foot plant distance from pelvis midline (0.18–0.52 m)
  kneeValgusDeg = 8,         // frontal knee medial collapse (0–22 deg)
  trunkLeanDeg = 4,          // + = lateral lean OVER plant foot (bad), - = lean INTO cut direction (good)
  kneeFlexDeg = 42,          // sagittal knee flexion at FFC (15° stiff -> 65° cushioned)
} = {}) {
  const bw = bodyMassKg * GRAVITY;
  const cutRad = Math.max(30, Math.min(180, cutAngleDeg)) * DEG;

  // Velocity deceleration demand rises sharply with cut angle
  const angleFactor = 0.35 + 0.65 * Math.sin(Math.min(Math.PI / 2, cutRad * 0.72));
  const totalDecelDv = approachSpeedMs * (0.45 + 0.55 * (1 - Math.cos(cutRad)) / 2);

  // Braking split between Penultimate Foot Contact (PFC) and Final Foot Contact (FFC)
  const pfcShare = Math.max(0.15, Math.min(0.68, pfcBrakingShare));
  const ffcShare = 1 - pfcShare;

  const dvPfc = totalDecelDv * pfcShare;
  const dvFfc = totalDecelDv * ffcShare;

  // Contact duration: stiffer (less knee flexion) shortens FFC contact time -> higher peak GRF!
  const stiffFactor = Math.max(0.72, Math.min(1.38, 1.32 - 0.01 * kneeFlexDeg));
  const ffcContactS = Math.max(0.16, Math.min(0.38, (0.21 + 0.0007 * cutAngleDeg) / stiffFactor));
  const pfcContactS = 0.22;

  // Peak horizontal AP braking forces (N) using half-sine impulse relationship (F_peak = pi/2 * m * dv / t)
  const peakBrakePfcN = (Math.PI / 2) * (bodyMassKg * dvPfc) / pfcContactS;
  const peakBrakeFfcN = (Math.PI / 2) * (bodyMassKg * dvFfc) / ffcContactS;
  const pfcToFfcRatio = peakBrakeFfcN > 1 ? peakBrakePfcN / peakBrakeFfcN : 2;

  // Frontal-plane resultant GRF at FFC (vertical + lateral redirection)
  const ffcSpeed = Math.max(1.5, approachSpeedMs - dvPfc);
  const fVertFfc = bw * (1.85 + 0.24 * ffcSpeed) * stiffFactor;
  const fLatFfc = bodyMassKg * (ffcSpeed * Math.sin(Math.min(Math.PI / 2, cutRad))) / ffcContactS * 0.85;
  const fFrontalMag = Math.hypot(fVertFfc, fLatFfc);

  // 2D Frontal-plane coordinates (m): pelvis centre at (0, 0.90 m), cut direction is LEFT (-x), plant foot is RIGHT (+x)
  const pelvis = { x: 0, y: 0.90 };
  const hipR = { x: 0.09, y: 0.88 };
  const hipL = { x: -0.09, y: 0.88 };
  const trunkLen = 0.52;
  const leanRad = trunkLeanDeg * DEG;
  const shoulder = {
    x: pelvis.x + trunkLen * Math.sin(leanRad),
    y: pelvis.y + trunkLen * Math.cos(leanRad),
  };
  const head = {
    x: shoulder.x + 0.16 * Math.sin(leanRad * 0.8),
    y: shoulder.y + 0.16 * Math.cos(leanRad * 0.8),
  };

  // Plant foot (right leg) sits laterally at +footPlantWidthM
  const footPlant = { x: footPlantWidthM, y: 0 };
  // Midpoint between hipR and footPlant shifted medially (-x) by dynamic knee valgus
  const midX = (hipR.x + footPlant.x) / 2;
  const midY = 0.46;
  const valgusShiftM = 0.44 * Math.sin(Math.max(0, kneeValgusDeg) * DEG);
  const kneePlant = { x: midX - valgusShiftM, y: midY };

  // Swing leg (left) tucked slightly inside
  const kneeSwing = { x: hipL.x - 0.05, y: 0.52 };
  const footSwing = { x: hipL.x - 0.08, y: 0.16 };

  // Effective CoM shifts laterally with trunk lean
  const com = {
    x: pelvis.x + 0.28 * Math.sin(leanRad) + 0.04 * (footPlantWidthM - 0.30),
    y: 0.95,
  };

  // GRF vector originates at footPlant and aims approximately toward CoM (with lateral lean pulling it further lateral!)
  // Lateral component directed from footPlant toward CoM:
  const grfDx = com.x - footPlant.x;
  const grfDy = com.y - footPlant.y;
  const grfLen = Math.hypot(grfDx, grfDy) || 1;
  const ux = grfDx / grfLen;
  const uy = grfDy / grfLen;

  // Signed perpendicular distance from kneePlant to GRF line of action (positive = GRF passes LATERAL to knee => external abduction / valgus moment!)
  // Vector from footPlant to kneePlant = (kx, ky); 2D cross product (kx * uy - ky * ux) gives signed perpendicular distance
  const kx = kneePlant.x - footPlant.x;
  const ky = kneePlant.y - footPlant.y;
  // Since GRF goes up-and-left (ux < 0, uy > 0), if knee is to the LEFT (medial) of GRF line, (ky * ux - kx * uy) > 0:
  const rawLeverM = ky * ux - kx * uy;
  // Add small lateral trunk-lean moment amplification when leaning over plant leg
  const leverArmM = Math.max(0.0, rawLeverM + Math.max(0, trunkLeanDeg) * 0.0012);

  // External Knee Abduction Moment (KAM = F * r)
  const kamNm = fFrontalMag * leverArmM;
  const kamNorm = kamNm / bodyMassKg; // N·m·kg⁻¹ (clinical high-risk often > 1.0–1.5 N·m·kg⁻¹)

  // Deterministic CMAS Score (0–11 scale, Jones & Donelon 2017 / Dos Santos et al. 2019)
  let cmas = 0;
  const cmasFlags = [];
  if (pfcToFfcRatio < 0.85) {
    cmas += 1;
    cmasFlags.push('Low penultimate braking (+1)');
  }
  if (footPlantWidthM > 0.36) {
    cmas += 2;
    cmasFlags.push('Wide lateral foot plant (+2)');
  } else if (footPlantWidthM > 0.30) {
    cmas += 1;
    cmasFlags.push('Moderate foot plant width (+1)');
  }
  if (kneeFlexDeg < 30) {
    cmas += 2;
    cmasFlags.push('Stiff / extended knee <30° (+2)');
  } else if (kneeFlexDeg < 40) {
    cmas += 1;
    cmasFlags.push('Limited knee flexion (+1)');
  }
  if (kneeValgusDeg >= 13) {
    cmas += 3;
    cmasFlags.push('Excessive dynamic knee valgus (+3)');
  } else if (kneeValgusDeg >= 7) {
    cmas += 2;
    cmasFlags.push('Moderate knee valgus (+2)');
  } else if (kneeValgusDeg >= 4) {
    cmas += 1;
    cmasFlags.push('Mild knee valgus (+1)');
  }
  if (trunkLeanDeg >= 10) {
    cmas += 2;
    cmasFlags.push('Lateral trunk lean over plant leg (+2)');
  } else if (trunkLeanDeg >= 4) {
    cmas += 1;
    cmasFlags.push('Slight lateral trunk lean (+1)');
  }
  if (approachSpeedMs >= 5.6 && cutAngleDeg >= 90) {
    cmas += 1;
    cmasFlags.push('High-velocity sharp cut (+1)');
  }
  cmas = Math.min(11, cmas);

  const riskTier =
    cmas <= 3
      ? { label: 'Low ACL Load Risk', level: 'good' }
      : cmas <= 6
        ? { label: 'Moderate ACL Load Risk', level: 'warn' }
        : { label: 'High ACL Load Risk', level: 'alert' };

  // Generate synchronised dual-step AP Braking Force trace (PFC then FFC, negative Fy = braking)
  const tTrace = [];
  const fyTrace = [];
  const dt = 0.005;
  const pfcStart = 0.08;
  const pfcEnd = pfcStart + pfcContactS;
  const ffcStart = pfcEnd + 0.11; // flight between penultimate and final contact
  const ffcEnd = ffcStart + ffcContactS;
  const tMax = ffcEnd + 0.08;

  for (let t = 0; t <= tMax; t += dt) {
    tTrace.push(Number(t.toFixed(3)));
    let fy = 0;
    if (t >= pfcStart && t <= pfcEnd) {
      const u = (t - pfcStart) / pfcContactS;
      fy = -peakBrakePfcN * Math.pow(Math.sin(Math.PI * u), 1.25);
    } else if (t >= ffcStart && t <= ffcEnd) {
      const u = (t - ffcStart) / ffcContactS;
      // Braking first 60% of FFC, then push-off propulsion (+Fy) in last 40%
      if (u <= 0.62) {
        fy = -peakBrakeFfcN * Math.sin((u / 0.62) * Math.PI);
      } else {
        const up = (u - 0.62) / 0.38;
        fy = peakBrakeFfcN * 0.55 * Math.sin(up * Math.PI);
      }
    }
    fyTrace.push(fy / bw); // normalised in BW for clean comparison
  }

  // Angle-velocity trade-off curve (typical max approach velocity achievable as cut angle increases 30° -> 180°)
  const tradeAngles = [];
  const tradeMaxSpeed = [];
  for (let a = 30; a <= 180; a += 10) {
    tradeAngles.push(a);
    tradeMaxSpeed.push(6.8 - 2.6 * Math.pow((a - 30) / 150, 1.15));
  }

  return {
    joints: { pelvis, hipR, hipL, shoulder, head, kneePlant, footPlant, kneeSwing, footSwing, com },
    grfUnit: { x: ux, y: uy },
    metrics: {
      kamNm,
      kamNorm,
      leverArmCm: leverArmM * 100,
      fFrontalN: fFrontalMag,
      fFrontalBw: fFrontalMag / bw,
      peakBrakePfcBw: peakBrakePfcN / bw,
      peakBrakeFfcBw: peakBrakeFfcN / bw,
      pfcToFfcRatio,
      ffcContactMs: ffcContactS * 1000,
      cmas,
      cmasFlags,
      riskTier,
    },
    brakingTrace: {
      time: tTrace,
      fyBw: fyTrace,
      pfcWindow: [pfcStart, pfcEnd],
      ffcWindow: [ffcStart, ffcEnd],
    },
    tradeOff: {
      angles: tradeAngles,
      maxSpeedMs: tradeMaxSpeed,
    },
  };
}
