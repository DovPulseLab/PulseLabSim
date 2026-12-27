/* Occlusion energetics: SW, PE, PVA, ME and Ca per beat, and where they are exported. */
import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../src/config/physiology';
import { simulateVCO } from '../src/model/vco';
import { ENERGETICS_COLUMNS, J_PER_MMHG_ML, loopArea, vcoEnergetics } from '../src/model/vcoEnergetics';
import { DEFAULT_RESEARCH, runResearch } from '../src/model/research';
import { buildReport } from '../src/model/researchReport';
import { researchWorkbook } from '../src/state/researchWorkbook';

const r = simulateVCO({ ...DEFAULTS, heart: 1 }), E = vcoEnergetics(r);

describe('occlusion energetics', () => {
  it('loopArea of a rectangle, signed by direction', () => {
    expect(loopArea([100, 100, 50, 50], [10, 90, 90, 10])).toBeCloseTo(50 * 80, 9);
    expect(loopArea([50, 50, 100, 100], [10, 90, 90, 10])).toBeCloseTo(-50 * 80, 9);
  });
  it('SW equals ejection work minus filling work (∫P·Q dt from the valve flows)', () => {
    const N = Math.round(r.T / r.dt);
    let w = 0; for (let k = 0; k < N; k++) w += r.trace.plv[k] * (r.trace.qao[k] - r.trace.qmv[k]) * r.dt;
    expect(Math.abs(E[0].sw - w) / w).toBeLessThan(0.01);
  });
  it('each row is internally consistent', () => {
    expect(E.length).toBe(r.beats.length);
    for (const e of E) {
      expect(e.sv).toBeCloseTo(e.edv - e.esv, 9); expect(e.ef).toBeCloseTo(e.sv / e.edv, 9); expect(e.ca).toBeCloseTo(e.sv / e.pp, 9);
      expect(e.pva).toBeCloseTo(e.sw + e.pe, 9); expect(e.me).toBeCloseTo(e.sw / e.pva, 9);
      expect(e.swJ).toBeCloseTo(e.sw * J_PER_MMHG_ML, 9);
      expect(e.me).toBeGreaterThan(0); expect(e.me).toBeLessThan(1);
    }
  });
  it('SW and PVA fall as filling falls', () => {
    for (let i = 2; i < E.length; i++) { expect(E[i].sw).toBeLessThan(E[i - 1].sw); expect(E[i].pva).toBeLessThan(E[i - 1].pva); }
  });
  it('another V0 changes PE, PVA and ME but not SW', () => {
    const x = vcoEnergetics(r, 10)[0];
    expect(x.sw).toBe(E[0].sw); expect(x.pe).toBeCloseTo(x.esp * (x.esv - 10) / 2, 9);
  });
  it('columns are in the lab order', () => {
    expect(ENERGETICS_COLUMNS.map(c => c[0])).toEqual(['EDV', 'ESV', 'EF', 'SV', 'Ca', 'ESP', 'EDP', 'Ped', 'PP', 'dP/dt', 'SW', 'SW (J)', 'PE', 'PVA', 'ME', 'V0_used']);
  });
});

describe('energetics in the Research export', () => {
  const o = { ...DEFAULT_RESEARCH, ages: [40], hrs: [70, 100], modes: [1], vco: { every: true, dropPes: 25, beats: 8 } };
  const { patients, runs } = runResearch(o), base = { fs: 250, created: 't', version: 'v3', options: o, waveforms: false };
  it('one row per beat for rest and every heart rate; control-beat values in Results', () => {
    const sh = researchWorkbook(patients, runs, base);
    const en = sh.find(s => s.name === 'Occlusion energetics')!;
    expect(en.rows.length).toBe(2 + 3 * 9);
    expect(en.rows.slice(2).every(row => row.every(c => c !== ''))).toBe(true);
    const k = (sh[0].rows[0] as string[]).indexOf('VCO_PVA');
    expect(sh[0].rows[2][k]).toBeCloseTo(vcoEnergetics(runs[0].vco!)[0].pva, 1);
    expect(buildReport(sh).trends.some(t => t.key === 'VCO_ME')).toBe(true);
  });
  it('can be left out', () => {
    expect(researchWorkbook(patients, runs, { ...base, vcoEnergetics: false }).map(s => s.name)).not.toContain('Occlusion energetics');
  });
});
