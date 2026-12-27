/* =====================================================================
   Pressure–volume energetics of a vena caval occlusion, one row per beat. Pure.

   SW   external (stroke) work = area enclosed by the P–V loop, mmHg·mL (shoelace
        formula on the simulated samples; the loop is closed from the last sample
        of the beat back to its end-diastolic point)
   PE   end-systolic potential energy = ESP · (ESV − V0) / 2, the triangle under
        the ESPVR (Suga 1979)
   PVA  SW + PE        ME = SW / PVA
   Ca   SV / PP (total arterial compliance, stroke-volume method)

   SV here is EDV − ESV, so that SV, EF and Ca follow from the volumes in the same
   row. It is slightly smaller than the aortic-flow SV of the "beats" sheets: a
   little blood still leaves after end-systole (the maximal P/(V − V0) point).
   V0 is the fitted ESPVR intercept of the run unless another value is passed.
   ===================================================================== */
import type { VCOResult } from './vco';

/** 1 mmHg·mL in joules. */
export const J_PER_MMHG_ML = 1.33322e-4;

export interface VCOEnergeticsRow {
  n: number;      // 0 = control beat
  edv: number; esv: number; ef: number; sv: number; ca: number;
  esp: number; edp: number; ped: number; pp: number; dpdt: number;
  sw: number; swJ: number; pe: number; pva: number; me: number;
  v0: number;     // V0 used for PE
}

/** Area enclosed by a loop, positive when traversed counter-clockwise (a pumping LV: ejection at high pressure). */
export function loopArea(v: readonly number[], p: readonly number[]): number {
  let a = 0;
  for (let i = 0, n = v.length; i < n; i++) { const j = i + 1 < n ? i + 1 : 0; a += v[i] * p[j] - v[j] * p[i]; }
  return a / 2;
}

export function vcoEnergetics(r: VCOResult, v0 = r.espvr.v0): VCOEnergeticsRow[] {
  return r.beats.map(b => {
    const sv = b.edv - b.esv, pp = b.aoSys - b.aoDia;
    const sw = loopArea(b.v, b.p), pe = b.esp * (b.esv - v0) / 2, pva = sw + pe;
    return {
      n: b.n, edv: b.edv, esv: b.esv, ef: sv / b.edv, sv, ca: sv / pp,
      esp: b.esp, edp: b.edp, ped: b.aoDia, pp, dpdt: b.dpdtMax,
      sw, swJ: sw * J_PER_MMHG_ML, pe, pva, me: sw / pva, v0
    };
  });
}

/** Export columns in the lab's order: header, unit, value, decimals. */
export const ENERGETICS_COLUMNS: [string, string, (e: VCOEnergeticsRow) => number, number][] = [
  ['EDV', 'mL', e => e.edv, 2], ['ESV', 'mL', e => e.esv, 2], ['EF', 'fraction', e => e.ef, 3], ['SV', 'mL (EDV − ESV)', e => e.sv, 2],
  ['Ca', 'mL/mmHg', e => e.ca, 3], ['ESP', 'mmHg', e => e.esp, 2], ['EDP', 'mmHg', e => e.edp, 2], ['Ped', 'mmHg (aortic)', e => e.ped, 2],
  ['PP', 'mmHg', e => e.pp, 2], ['dP/dt', 'mmHg/s', e => e.dpdt, 1], ['SW', 'mmHg·mL', e => e.sw, 1], ['SW (J)', 'J per beat', e => e.swJ, 4],
  ['PE', 'mmHg·mL', e => e.pe, 1], ['PVA', 'mmHg·mL', e => e.pva, 1], ['ME', 'SW/PVA', e => e.me, 3], ['V0_used', 'mL', e => e.v0, 2]
];

/** README text shared by the two workbooks. */
export const ENERGETICS_NOTE = 'One row per beat, 0 = control. SV = EDV − ESV (slightly below the aortic-flow SV of the beats sheet); EF = SV/EDV; Ca = SV/PP; Ped and PP are aortic diastolic and pulse pressure; dP/dt = peak LV dP/dt; '
  + 'SW = area of the pressure–volume loop; SW (J) = SW × 1.33322 × 10⁻⁴, per beat; PE = ESP × (ESV − V0) / 2; PVA = SW + PE; ME = SW / PVA. '
  + 'V0 is the fitted ESPVR intercept of the same occlusion (V0_used). PE, PVA and ME depend on it: to use another V0, recalculate PE = ESP × (ESV − V0) / 2.';
