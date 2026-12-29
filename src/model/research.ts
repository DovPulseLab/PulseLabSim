/* =====================================================================
   Research generator. Pure. Runs healthy patients of chosen ages across a
   heart-rate grid in each response mode, and returns one row per run plus
   each patient's resting profile and the beat itself (for waveform export).

   Patients: sex and age set, height and weight interpolated between the
   healthy study profiles (25, 45, 65, 80 y; held flat outside), everything
   else from the calibration (aortic diameter, PWV, SV, radius, Γ and, with
   the ventricle, Ees). Ages below 25 y use the 25-year-old reference data.
   No drugs. A run = applyDrugEffects (which applies the response mode)
   then one steady beat.
   ===================================================================== */
import { DEFAULTS, RESPONSE, STUDY_PROFILES, type Params } from '../config/physiology';
import { applyDrugEffects } from '../engine/kinetics';
import { applyCalibration, bsaDuBois, extrapolatedAt, interp } from './calibrate';
import { simulate, type BeatResult } from './solve';
import { simulateVCO, type VCOResult } from './vco';
import { vcoEnergetics, type VCOEnergeticsRow } from './vcoEnergetics';

export const RESEARCH_AGES = [20, 40, 60, 80] as const;
export const RESEARCH_HRS = [60, 70, 80, 90, 100, 110, 120] as const;
/** Response modes offered: Params.resp values. Exercise acts only above the resting rate
 *  (it is a response to rising intensity), so at or below it a run is flagged in `clamped`. */
export const RESEARCH_MODES: { resp: number; label: string }[] = [
  { resp: 0, label: 'Independent' }, { resp: 1, label: 'Pacing' }, { resp: 2, label: 'Exercise' }, { resp: 3, label: 'Physiologic' }
];

export interface ResearchOptions {
  sexes: readonly number[]; // 0 men, 1 women (either or both)
  ages: readonly number[];
  hrs: readonly number[];
  modes: readonly number[]; // resp values
  /** intrinsic aortic PWV levels (m/s) to run each patient at, each giving a patient of its own;
   *  absent or empty = the calibrated PWV for that patient's age */
  pwvs?: readonly number[];
  heart: number;            // 1 = Ventricle (v3), 0 = fixed flow (v2)
  hrRest: number;           // bpm, the resting rate the response modes are anchored to
  /** vena caval occlusion (Ventricle v3 only): always once per patient at rest; `every` adds one per run */
  vco?: ResearchVCO;
}
export interface ResearchVCO {
  every: boolean;           // also at every heart rate (slower)
  /** modes (resp values) the every-heart-rate occlusion runs in; absent = every chosen mode */
  modes?: number[];
  dropPes: number;          // mmHg
  beats: number;            // occlusion beats
}
export const DEFAULT_RESEARCH: ResearchOptions = {
  sexes: [0], ages: RESEARCH_AGES, hrs: RESEARCH_HRS, modes: RESEARCH_MODES.map(m => m.resp), heart: 1, hrRest: DEFAULTS.hrRest
};

export interface ResearchPatient {
  id: string;               // "M20", "F60", …
  label: string;
  params: Params;           // calibrated inputs, resting HR
  rest: BeatResult;         // resting beat (Independent, HR = hrRest)
  note: string;             // provenance of the inputs
  pwv: number;              // intrinsic aortic PWV used (m/s): the calibrated value, or the swept one
  vco?: VCOResult;          // occlusion at rest (Independent, resting HR)
}
export interface ResearchRun {
  patient: string; sex: string; age: number; mode: string; hr: number;
  pwv: number;              // intrinsic aortic PWV of this run (m/s)
  beat: BeatResult;
  clamped: string[];        // inputs held at a slider limit by the response mode
  vco?: VCOResult;          // occlusion at this mode and heart rate (when vco.every)
}

/** Height and weight for a sex and age, interpolated between the healthy study profiles. */
export function bodySize(sex: number, age: number): { height: number; weight: number } {
  const ps = Object.values(STUDY_PROFILES).filter(p => p.sex === sex).sort((a, b) => a.age - b.age);
  return { height: interp(ps.map(p => [p.age, p.height] as const), age), weight: interp(ps.map(p => [p.age, p.weight] as const), age) };
}

/** One patient. `pwv` (m/s), when given, replaces the calibrated intrinsic aortic PWV and nothing
 *  else, so stiffness varies with the rest of the patient held at their age-appropriate values;
 *  the patient then gets an id and label of its own. */
export function researchPatient(sex: number, age: number, heart: number, hrRest: number, pwv?: number): ResearchPatient {
  const size = bodySize(sex, age);
  const params = applyCalibration({ ...DEFAULTS, sex, age, ...size, heart, hrRest, hr: hrRest, resp: 0 });
  const calibrated = params.cAo;
  if (pwv != null) params.cAo = pwv;
  const ext = extrapolatedAt(age);
  const note = [
    ext.length ? `outside the reference data for ${ext.join(', ')}: those inputs are held at the nearest age with data` : '',
    'height and weight interpolated between the healthy study profiles',
    pwv != null ? `intrinsic aortic PWV set to ${pwv} m/s in place of the calibrated ${calibrated.toFixed(1)} m/s for this age; every other input is the calibrated one` : ''
  ].filter(Boolean).join('; ');
  const tag = pwv != null ? `-PWV${pwv}` : '';
  return {
    id: `${sex ? 'F' : 'M'}${age}${tag}`,
    label: `Healthy ${sex ? 'woman' : 'man'} (${age} y)${pwv != null ? `, aortic PWV ${pwv} m/s` : ''}`,
    params, rest: simulate(params), note, pwv: params.cAo
  };
}

/** The PWV levels a run covers: the chosen ones, or one unswept patient per sex and age. */
export const pwvLevels = (o: ResearchOptions): (number | undefined)[] => (o.pwvs?.length ? [...o.pwvs] : [undefined]);

/** Number of steps researchRuns() yields progress for (runs plus occlusions). */
export function researchSteps(o: ResearchOptions): number {
  const pts = o.sexes.length * o.ages.length * pwvLevels(o).length;
  const runs = pts * o.modes.length * o.hrs.length;
  const vm = o.vco?.every ? o.modes.filter(m => !o.vco!.modes || o.vco!.modes.includes(m)).length : 0;
  const v = o.vco && o.heart === 1 ? pts * (1 + vm * o.hrs.length) : 0;
  return runs + v;
}

/** All runs, in order patient → mode → HR. `onProgress` lets a caller yield between runs. */
export function* researchRuns(o: ResearchOptions): Generator<{ done: number; total: number; patient?: ResearchPatient; run?: ResearchRun }> {
  const total = researchSteps(o), vco = o.heart === 1 ? o.vco : undefined;
  const vopt = vco ? { dropPes: vco.dropPes, beats: vco.beats } : undefined;
  let done = 0;
  for (const sex of o.sexes) for (const age of o.ages) for (const pwv of pwvLevels(o)) {
    const pt = researchPatient(sex, age, o.heart, o.hrRest, pwv);
    if (vopt) { pt.vco = simulateVCO(pt.params, vopt); done++; }
    yield { done, total, patient: pt };
    for (const resp of o.modes) {
      const mode = RESEARCH_MODES.find(m => m.resp === resp)?.label ?? `mode ${resp}`;
      for (const hr of o.hrs) {
        const e = applyDrugEffects({ ...pt.params, hr, resp }, [], 0);
        const beat = simulate(e.params);
        done++;
        const clamped: string[] = [...e.clamped];
        if (resp === 2 && hr <= o.hrRest) clamped.push('exercise_at_or_below_resting_rate');   // no exercise response below the resting rate: equals Independent
        const run: ResearchRun = { patient: pt.id, sex: sex ? 'female' : 'male', age, mode, hr, pwv: pt.pwv, beat, clamped };
        if (vopt && vco!.every && (!vco!.modes || vco!.modes.includes(resp))) { run.vco = simulateVCO(e.params, vopt); done++; }
        yield { done, total, run };
      }
    }
  }
}

/** Everything at once (tests and scripts). */
export function runResearch(o: ResearchOptions = DEFAULT_RESEARCH): { patients: ResearchPatient[]; runs: ResearchRun[] } {
  const patients: ResearchPatient[] = [], runs: ResearchRun[] = [];
  for (const s of researchRuns(o)) { if (s.patient) patients.push(s.patient); if (s.run) runs.push(s.run); }
  return { patients, runs };
}

/** Columns of the results sheet: header, unit, value. */
export const RESULT_COLUMNS: [string, string, (r: ResearchRun) => number | string][] = [
  ['patient', '', r => r.patient], ['sex', '', r => r.sex], ['age', 'y', r => r.age], ['mode', '', r => r.mode], ['heart_rate', 'bpm', r => r.hr],
  ['aortic_PWV_input', 'm/s', r => r.pwv], ['aortic_PWV_operating', 'm/s', r => r.beat.m.cAoOp],
  ['cuff_SBP', 'mmHg', r => r.beat.m.bSBP], ['cuff_DBP', 'mmHg', r => r.beat.m.bDBP],
  ['central_SBP', 'mmHg', r => r.beat.m.Ps], ['central_DBP', 'mmHg', r => r.beat.m.Pd],
  ['central_PP', 'mmHg', r => r.beat.m.PP], ['augmentation_pressure_AP', 'mmHg', r => r.beat.m.AP],
  ['AIx', '%', r => r.beat.m.AIx], ['tau_RC', 's', r => r.beat.m.tau],
  ['ejection_duration', 'ms', r => r.beat.m.et], ['EF', '%', r => r.beat.m.ef],
  ['LV_dPdt_max', 'mmHg/s', r => r.beat.m.dpdtMax], ['LVEDP', 'mmHg', r => r.beat.m.lvEDP], ['LVESP', 'mmHg', r => r.beat.m.lvESP],
  ['MAP', 'mmHg', r => r.beat.m.map], ['stroke_volume', 'mL', r => (r.beat.lv ? r.beat.m.svOut : r.beat.params.sv)],
  ['cardiac_output', 'L/min', r => (r.beat.lv ? r.beat.m.svOut : r.beat.params.sv) * r.beat.params.hr / 1000],
  ['SVR', 'dyn·s·cm⁻⁵', r => r.beat.m.svrDyn], ['EDV', 'mL', r => r.beat.m.edv], ['ESV', 'mL', r => r.beat.m.esv],
  ['inputs_at_slider_limit', '', r => r.clamped.join(' ')]
];

/** Energetics of the control beat (before filling falls) of an occlusion. */
const ctl = (v: VCOResult | undefined, k: keyof VCOEnergeticsRow): number | string => (v ? vcoEnergetics(v)[0][k] : '');

/** Occlusion columns, added to the results sheet when the occlusion ran at every heart rate. */
export const VCO_COLUMNS: [string, string, (r: ResearchRun) => number | string][] = [
  ['VCO_Ees', 'mmHg/mL', r => r.vco?.espvr.slope ?? ''], ['VCO_V0', 'mL', r => r.vco?.espvr.v0 ?? ''], ['VCO_r2', '', r => r.vco?.espvr.r2 ?? ''],
  ['VCO_Pes_fall', 'mmHg', r => r.vco?.dropPes ?? ''], ['VCO_filling_fall', 'mmHg', r => r.vco?.dPla ?? ''],
  ['VCO_SW', 'mmHg·mL', r => ctl(r.vco, 'sw')], ['VCO_PE', 'mmHg·mL', r => ctl(r.vco, 'pe')], ['VCO_PVA', 'mmHg·mL', r => ctl(r.vco, 'pva')], ['VCO_ME', 'SW/PVA', r => ctl(r.vco, 'me')]
];

/** Columns always written (they identify the row). */
export const ID_COLUMNS = ['patient', 'sex', 'age', 'mode', 'heart_rate'];
/** Optional output columns with a plain-language label for the checkboxes. */
export const OUTPUT_LABELS: Record<string, string> = {
  cuff_SBP: 'Cuff SBP', cuff_DBP: 'Cuff DBP', central_SBP: 'Central SBP', central_DBP: 'Central DBP', central_PP: 'Central PP',
  augmentation_pressure_AP: 'Augmentation pressure (AP)', AIx: 'AIx (%)', tau_RC: 'τ = R·C (s)', ejection_duration: 'Ejection duration',
  EF: 'EF', LV_dPdt_max: 'LV dP/dt max', LVEDP: 'LVEDP', LVESP: 'LVESP', MAP: 'MAP', stroke_volume: 'Stroke volume',
  cardiac_output: 'Cardiac output', SVR: 'SVR', EDV: 'EDV', ESV: 'ESV',
  aortic_PWV_input: 'Aortic PWV (input)', aortic_PWV_operating: 'Aortic PWV (operating)', inputs_at_slider_limit: 'Inputs held at a slider limit'
};

/** Columns of the patient-profile sheet (resting, Independent, HR = hrRest). */
export const PROFILE_ROWS: [string, string, (p: ResearchPatient) => number | string][] = [
  ['Patient', '', p => p.label], ['Sex', '', p => (p.params.sex ? 'female' : 'male')], ['Age', 'y', p => p.params.age],
  ['Height', 'cm', p => p.params.height], ['Weight', 'kg', p => p.params.weight], ['Body surface area', 'm²', p => bsaDuBois(p.params.height, p.params.weight)],
  ['Resting heart rate', 'bpm', p => p.params.hrRest],
  ['Stroke volume at rest', 'mL', p => (p.rest.lv ? p.rest.m.svOut : p.params.sv)],
  ['Cardiac output at rest', 'L/min', p => (p.rest.lv ? p.rest.m.svOut : p.params.sv) * p.params.hr / 1000],
  ['SVR at rest', 'dyn·s·cm⁻⁵', p => p.rest.m.svrDyn],
  ['Aortic PWV at rest (operating)', 'm/s', p => p.rest.m.cAoOp], ['Aortic PWV, intrinsic input', 'm/s', p => p.params.cAo],
  ['Aortic diameter', 'cm', p => p.params.diam], ['Arteriolar radius (input)', '% of reference', p => p.params.radius], ['Reflection coefficient Γ', '', p => p.params.gamma],
  ['Cuff BP at rest', 'mmHg', p => `${p.rest.m.bSBP.toFixed(0)}/${p.rest.m.bDBP.toFixed(0)}`], ['Central BP at rest', 'mmHg', p => `${p.rest.m.Ps.toFixed(0)}/${p.rest.m.Pd.toFixed(0)}`],
  ['MAP at rest', 'mmHg', p => p.rest.m.map], ['AIx at rest', '%', p => p.rest.m.AIx],
  ['Ees (contractility)', 'mmHg/mL', p => p.rest.m.ees], ['EDV at rest', 'mL', p => p.rest.m.edv], ['EF at rest', '%', p => p.rest.m.ef],
  ['LVEDP at rest', 'mmHg', p => p.rest.m.lvEDP], ['LV dP/dt max at rest', 'mmHg/s', p => p.rest.m.dpdtMax],
  ['Notes', '', p => p.note]
];
/** Extra profile rows when the occlusion ran. */
export const VCO_PROFILE_ROWS: [string, string, (p: ResearchPatient) => number | string][] = [
  ['Occlusion ESPVR slope Ees (fitted)', 'mmHg/mL', p => p.vco?.espvr.slope ?? ''], ['Occlusion ESPVR V0 (fitted)', 'mL', p => p.vco?.espvr.v0 ?? ''],
  ['Occlusion ESPVR r²', '', p => p.vco?.espvr.r2 ?? ''], ['Occlusion: fall in Pes', 'mmHg', p => p.vco?.dropPes ?? ''],
  ['Occlusion: filling pressure before → after', 'mmHg', p => p.vco ? `${p.vco.pla0.toFixed(1)} → ${(p.vco.pla0 - p.vco.dPla).toFixed(1)}` : ''],
  ['Occlusion: EDV first → last beat', 'mL', p => p.vco ? `${p.vco.beats[0].edv.toFixed(0)} → ${p.vco.beats[p.vco.beats.length - 1].edv.toFixed(0)}` : ''],
  ['Stroke work SW (control beat)', 'mmHg·mL', p => ctl(p.vco, 'sw')], ['Potential energy PE (control beat)', 'mmHg·mL', p => ctl(p.vco, 'pe')],
  ['Pressure–volume area PVA (control beat)', 'mmHg·mL', p => ctl(p.vco, 'pva')], ['Mechanical efficiency SW/PVA (control beat)', '', p => ctl(p.vco, 'me')]
];

export const EXERCISE_NOTE = 'Exercise: stroke volume rises with intensity (rest → 50 W → peak, Pandey 2020) and MAP by 0.21 % per bpm above rest (Wheatley), so SVR falls. With the ventricle, the stroke-volume rise acts through contractility (sympathetic inotropy), as pacing acts through preload. It is a response to rising intensity, so at or below the resting heart rate it does nothing and the run equals Independent (flagged in inputs_at_slider_limit).';

export const PACING_NOTE = `Pacing: cardiac output × (1 + ${(RESPONSE.pacingCoPerBpm * 100).toFixed(3)} %/bpm) and MAP × (1 + ${(RESPONSE.pacingMapPerBpm * 100).toFixed(2)} %/bpm) above the resting rate (Ross 1965; Lazim 2025).`;
