/* Research generator: patients × modes × heart rates, and its workbook. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_RESEARCH, RESEARCH_MODES, researchPatient, researchSteps, RESULT_COLUMNS, bodySize, runResearch } from '../src/model/research';
import { researchWorkbook } from '../src/state/researchWorkbook';
import { writeXlsx } from '../src/state/xlsx';
import { buildReport } from '../src/model/researchReport';

const o = { ...DEFAULT_RESEARCH, ages: [20, 80], hrs: [60, 90, 120], modes: [0, 1, 3] };
const { patients, runs } = runResearch(o);

describe('research runs', () => {
  it('runs every patient × mode × heart rate', () => {
    expect(patients.map(p => p.id)).toEqual(['M20', 'M80']);
    expect(runs.length).toBe(2 * 3 * 3);
  });
  it('every requested column is a finite number with the ventricle', () => {
    for (const r of runs) for (const [name, , get] of RESULT_COLUMNS) {
      const v = get(r);
      if (typeof v === 'number') expect(Number.isFinite(v), `${r.patient} ${r.mode} ${r.hr} ${name}`).toBe(true);
    }
  });
  it('heart rate is applied; Independent at the resting rate equals the profile', () => {
    for (const r of runs) expect(r.beat.params.hr).toBe(r.hr);
    const p = patients[1], m = runs.find(r => r.patient === 'M80' && r.mode === 'Independent' && r.hr === 60)!;
    expect(m.beat.params.age).toBe(80);
    expect(p.rest.params.hr).toBe(70);
  });
  it('Pacing holds cardiac output; Physiologic equals Pacing without drugs', () => {
    const co = (mode: string, hr: number) => { const r = runs.find(x => x.patient === 'M80' && x.mode === mode && x.hr === hr)!; return r.beat.m.svOut * hr; };
    expect(Math.abs(co('Pacing', 120) / co('Pacing', 60) - 1)).toBeLessThan(0.05);
    expect(co('Physiologic', 90)).toBeCloseTo(co('Pacing', 90), 6);
  });
  it('body size is interpolated and held flat below 25 y', () => {
    expect(bodySize(0, 20)).toEqual(bodySize(0, 25));
    const m = bodySize(0, 35); expect(m.height).toBeLessThan(177); expect(m.height).toBeGreaterThan(176);
  });
});

describe('research workbook', () => {
  const sheets = researchWorkbook(patients, runs, { fs: 250, created: 'test', version: 'v3', options: o });
  it('Results first, README last, one waveform sheet per patient', () => {
    expect(sheets.map(s => s.name)).toEqual(['Results', 'Summary tables', 'Patient profiles', 'M20 waveforms', 'M80 waveforms', 'README']);
    expect(sheets[0].rows.length).toBe(2 + runs.length);
  });
  it('waveform sheets hold one beat per run at the sampling rate', () => {
    const w = sheets.find(s => s.name === 'M20 waveforms')!, expected = runs.filter(r => r.patient === 'M20').reduce((n, r) => n + Math.round(250 * r.beat.d.T), 0);
    expect(w.rows.length - 2).toBe(expected);
    expect(w.rows[0]).toEqual(['mode', 'heart_rate', 'sample', 'time', 'aortic_pressure', 'aortic_flow', 'aortic_dPdt', 'lv_pressure', 'lv_volume', 'lv_dPdt']);
    expect(Number(w.rows[2][7])).toBeLessThan(25);   // LV pressure starts at end-diastole (LVEDP), not aortic diastolic pressure
  });
  it('writes a valid xlsx (zip) file', () => {
    const b = writeXlsx(sheets);
    expect(b[0]).toBe(0x50); expect(b[1]).toBe(0x4b);
  });
});

describe('research choices', () => {
  it('both sexes: each age for each sex', () => {
    const r = runResearch({ ...DEFAULT_RESEARCH, sexes: [0, 1], ages: [40], hrs: [70], modes: [0] });
    expect(r.patients.map(p => p.id)).toEqual(['M40', 'F40']);
    expect(r.runs.map(x => x.sex)).toEqual(['male', 'female']);
  });
  it('chosen columns and sheets only (ID columns always)', () => {
    const sh = researchWorkbook(patients, runs, { fs: 250, created: 't', version: 'v3', options: o, columns: ['EF', 'LV_dPdt_max'], profiles: false, waveforms: false });
    expect(sh.map(s => s.name)).toEqual(['Results', 'Summary tables', 'README']);
    expect(sh[0].rows[0]).toEqual(['patient', 'sex', 'age', 'mode', 'heart_rate', 'EF', 'LV_dPdt_max']);
  });
});

describe('research: vena caval occlusion', () => {
  const vo = { ...DEFAULT_RESEARCH, sexes: [0], ages: [40], hrs: [70, 100], modes: [0], vco: { every: false, dropPes: 25, beats: 10 } };
  it('once per patient at rest: fits, beats and loops sheets; no VCO columns in Results', () => {
    const r = runResearch(vo);
    expect(r.patients[0].vco!.espvr.r2).toBeGreaterThan(0.99);
    expect(r.runs.every(x => !x.vco)).toBe(true);
    const sh = researchWorkbook(r.patients, r.runs, { fs: 500, created: 't', version: 'v3', options: vo });
    expect(sh.map(s => s.name)).toEqual(['Results', 'Summary tables', 'Patient profiles', 'Occlusion fits', 'Occlusion beats', 'Occlusion energetics', 'Occlusion loops (rest)', 'M40 waveforms', 'README']);
    expect(sh[0].rows[0]).not.toContain('VCO_Ees');
    expect(sh[3].rows.length).toBe(3);                       // header, units, rest
    expect(sh[4].rows.length).toBe(2 + 11);                  // control + 10 beats
    expect(sh[2].rows.some(row => row[0] === 'Occlusion ESPVR slope Ees (fitted)')).toBe(true);
  });
  it('at every heart rate too: VCO columns in Results and one fit per run', () => {
    const o2 = { ...vo, vco: { ...vo.vco, every: true } };
    const r = runResearch(o2);
    const sh = researchWorkbook(r.patients, r.runs, { fs: 500, created: 't', version: 'v3', options: o2, vcoLoops: false });
    expect(sh.map(s => s.name)).not.toContain('Occlusion loops (rest)');
    const head = sh[0].rows[0] as string[], k = head.indexOf('VCO_Ees');
    expect(k).toBeGreaterThan(0);
    expect(sh[0].rows.slice(2).every(row => Number(row[k]) > 0.5)).toBe(true);
    expect(sh[3].rows.length).toBe(2 + 1 + 2);              // rest + two heart rates
  });
  it('is skipped with the fixed-flow heart', () => {
    const r = runResearch({ ...vo, heart: 0 });
    expect(r.patients[0].vco).toBeUndefined();
  });
});

describe('research: occlusion in chosen modes only', () => {
  it('runs the every-heart-rate occlusion only in the ticked modes', () => {
    const o = { ...DEFAULT_RESEARCH, sexes: [0], ages: [40], hrs: [70, 100], modes: [0, 1], vco: { every: true, modes: [1], dropPes: 25, beats: 8 } };
    expect(researchSteps(o)).toBe(4 + 1 + 2);           // 4 runs, 1 rest occlusion, 2 Pacing occlusions
    const r = runResearch(o);
    expect(r.runs.filter(x => x.vco).map(x => x.mode)).toEqual(['Pacing', 'Pacing']);
    expect(r.runs.filter(x => x.mode === 'Independent').every(x => !x.vco)).toBe(true);
  });
});

describe('research: exercise mode', () => {
  const o = { ...DEFAULT_RESEARCH, sexes: [0], ages: [45], hrs: [70, 100], modes: [0, 2], hrRest: 70, vco: { every: true, modes: [2], dropPes: 20, beats: 8 } };
  const r = runResearch(o);
  const at = (mode: string, hr: number) => r.runs.find(x => x.mode === mode && x.hr === hr)!;
  it('is offered as a mode and runs', () => {
    expect(RESEARCH_MODES.map(m => m.label)).toEqual(['Independent', 'Pacing', 'Exercise', 'Physiologic']);
    expect(r.runs.filter(x => x.mode === 'Exercise').length).toBe(2);
  });
  it('above the resting rate it raises stroke volume and lowers SVR against Independent', () => {
    const e = at('Exercise', 100), i = at('Independent', 100);
    expect(e.beat.m.svOut).toBeGreaterThan(i.beat.m.svOut);
    expect(e.beat.m.svrDyn).toBeLessThan(i.beat.m.svrDyn);
    expect(e.clamped).not.toContain('exercise_at_or_below_resting_rate');
  });
  it('at the resting rate it does nothing and says so', () => {
    const e = at('Exercise', 70), i = at('Independent', 70);
    expect(e.beat.m.svOut).toBeCloseTo(i.beat.m.svOut, 6);
    expect(e.clamped).toContain('exercise_at_or_below_resting_rate');
  });
  it('the occlusion runs in Exercise and fills every energetics column', () => {
    const v = at('Exercise', 100).vco!;
    expect(v.espvr.r2).toBeGreaterThan(0.99);
    const sh = researchWorkbook(r.patients, r.runs, { fs: 250, created: 't', version: 'v3', options: o, waveforms: false });
    const en = sh.find(s => s.name === 'Occlusion energetics')!;
    expect(en.rows.slice(2).every(row => row.every(c => c !== ''))).toBe(true);
    expect(sh.find(s => s.name === 'README')!.rows.some(row => row[0] === 'Exercise')).toBe(true);
    const rep = buildReport(sh);
    expect(rep.modes).toContain('Exercise');
    expect(rep.flags.some(f => f.includes('Exercise acts only above'))).toBe(true);
  });
});

describe('research: aortic PWV sweep', () => {
  const o = { ...DEFAULT_RESEARCH, sexes: [0], ages: [45], hrs: [70, 90], modes: [1], pwvs: [5, 8, 11], hrRest: 70,
    vco: { every: true, modes: [1], dropPes: 20, beats: 8 } };
  const r = runResearch(o);
  const pid = (p: number) => `M45-PWV${p}`;

  it('makes one patient per level, with that PWV and nothing else changed', () => {
    expect(r.patients.map(p => p.id)).toEqual([pid(5), pid(8), pid(11)]);
    const base = researchPatient(0, 45, 1, 70);
    for (const [i, lvl] of [5, 8, 11].entries()) {
      const p = r.patients[i];
      expect(p.params.cAo).toBeCloseTo(lvl, 9);
      expect(p.pwv).toBeCloseTo(lvl, 9);
      for (const k of ['sv', 'radius', 'diam', 'ees', 'gamma', 'height', 'weight', 'age'] as const) expect(p.params[k]).toBeCloseTo(base.params[k], 9);
      expect(p.note).toContain('intrinsic aortic PWV set to');
      expect(p.label).toContain(`${lvl} m/s`);
    }
  });
  it('a stiffer aorta widens central pulse pressure and raises PWV in the results', () => {
    const at = (p: number) => r.runs.find(x => x.patient === pid(p) && x.hr === 70)!;
    expect(at(11).beat.m.PP).toBeGreaterThan(at(5).beat.m.PP);
    expect(at(11).beat.m.cAoOp).toBeGreaterThan(at(5).beat.m.cAoOp);
    expect(at(8).pwv).toBe(8);
  });
  it('counts the steps it yields', () => {
    expect(researchSteps(o)).toBe(3 * (1 + 1 * 2) + 3 * 1 * 2);
    expect(r.runs.length).toBe(3 * 1 * 2);
  });
  it('keeps every level separate in the workbook and the report', () => {
    const sh = researchWorkbook(r.patients, r.runs, { fs: 250, created: 't', version: 'v3', options: o, waveforms: false });
    const res = sh[0], head = res.rows[0] as string[];
    const ip = head.indexOf('aortic_PWV_input'), io = head.indexOf('aortic_PWV_operating');
    expect(ip).toBeGreaterThan(-1);
    const nums = (v: unknown[]) => [...new Set(v as number[])].sort((a, b) => a - b);
    expect(nums(res.rows.slice(2).map(x => x[ip]))).toEqual([5, 8, 11]);
    // the operating value tracks the input, above or below it as the patient's MAP sits above or below
    // the 93 mmHg reference, and it also moves with heart rate, so it is a value per row, not per level
    expect(res.rows.slice(2).every(x => Math.abs((x[io] as number) / (x[ip] as number) - 1) < 0.25)).toBe(true);
    expect(nums(res.rows.slice(2).filter(x => x[head.indexOf('heart_rate')] === 70).map(x => x[io]))).toHaveLength(3);
    for (const name of ['Occlusion energetics', 'Occlusion fits', 'Occlusion beats']) {
      const s = sh.find(x => x.name === name)!;
      expect(s.rows[0][1]).toBe('aortic_PWV');
      expect(s.rows.slice(2).every(x => x.every(c => c !== ''))).toBe(true);
      expect([...new Set(s.rows.slice(2).map(x => x[1] as number))].sort((a, b) => a - b)).toEqual([5, 8, 11]);
    }
    expect(sh.find(x => x.name === 'README')!.rows.some(x => x[0] === 'Aortic PWV')).toBe(true);
    const rep = buildReport(sh);
    expect(rep.patients.map(p => p.id)).toEqual([pid(5), pid(8), pid(11)]);
    expect(rep.trends.filter(t => t.key === 'central_PP')[0].per.length).toBe(3);
    expect(rep.findings.some(f => f.includes('**Aortic stiffness**'))).toBe(true);
    expect(rep.findings.some(f => f.includes('**Age effect**'))).toBe(false);
  });
  it('without pwvs nothing changes', () => {
    const plain = runResearch({ ...o, pwvs: undefined });
    expect(plain.patients.map(p => p.id)).toEqual(['M45']);
    expect(plain.patients[0].pwv).toBeCloseTo(researchPatient(0, 45, 1, 70).params.cAo, 9);
  });
});
