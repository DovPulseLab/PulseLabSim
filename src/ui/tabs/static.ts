/* Validation and Methods tabs: static content, rendered once. */
import { methodsHtml } from '../../config/methods';
import { runValidation, type Verdict } from '../../model/validation';
import { runStudyValidation, type StudyCheck } from '../../model/validationStudy';
import { LV_POPULATIONS, LV_PUBLISHED, LV_REFERENCE_SOURCE, OLDER_FROM_AGE, fmtRange, healthyRangeFor, type LVRange } from '../../config/lvReference';
import { runV3Validation } from '../../model/validationV3';
import { $ } from '../dom';

const f = (v: number | null, d = 1) => v == null ? '—' : v.toFixed(d);
const V: Record<string, Record<Verdict, string>> = {
  formula: { pass: '<span class="pass">✓ match</span>', near: '<span class="near">≈ close</span>', fail: '<span class="fail">✗ off</span>' },
  case: { pass: '<span class="pass">✓ match</span>', near: '<span class="near">≈</span>', fail: '<span class="fail">✗</span>' },
  age: { pass: '<span class="pass">✓ same direction</span>', near: '<span class="near">◐ partial</span>', fail: '<span class="fail">✗ opposite</span>' },
  drug: { pass: '<span class="pass">✓ direction</span>', near: '<span class="near">≈</span>', fail: '<span class="fail">✗</span>' },
  mech: { pass: '<span class="pass">✓ reproduced</span>', near: '<span class="near">≈</span>', fail: '<span class="fail">✗ not reproduced</span>' },
  study: { pass: '<span class="pass">✓ in range</span>', near: '<span class="near">≈ near</span>', fail: '<span class="fail">✗ outside</span>' }
};
const SUMMARY: [string, string, number][] = [
  ['bSBP', 'Cuff SBP (mmHg)', 0], ['bDBP', 'Cuff DBP (mmHg)', 0], ['iaSBP', 'Intra-arterial brachial SBP (mmHg)', 0], ['iaDBP', 'Intra-arterial brachial DBP (mmHg)', 0], ['map', 'MAP (mmHg)', 0], ['Ps', 'Central SBP, true aortic (mmHg)', 0], ['devCSBP', 'Central SBP, device estimate (mmHg)', 0], ['Pd', 'Central DBP (mmHg)', 0],
  ['PP', 'Central PP (mmHg)', 0], ['bPP', 'Cuff PP (mmHg)', 0], ['amp', 'Cuff − device central SBP (mmHg)', 0], ['ppa', 'PP amplification (×)', 2],
  ['AIx', 'AIx (%)', 0], ['AIx75', 'AIx @ 75 bpm (%)', 0], ['pwv', 'Aortic PWV, operating (m/s)', 1], ['dtp', 'Δtp (ms)', 0], ['et', 'LVET (ms)', 0],
  ['co', 'Cardiac output (L/min)', 2], ['ci', 'Cardiac index (L/min/m²)', 2], ['svr', 'SVR (dyn·s·cm⁻⁵)', 0], ['ctot', 'Total compliance (mL/mmHg)', 2],
  ['svpp', 'SV / PP (mL/mmHg)', 2], ['rc', 'Windkessel RC (s)', 2], ['tauFit', 'Decay τ, asymptote 0 (s)', 2], ['tauFree', 'Decay τ, asymptote fitted (s)', 2],
  ['pInf', 'Decay asymptote P∞ (mmHg)', 0], ['decayRate', 'Decay rate (mmHg/s)', 0], ['sevr', 'SEVR (%)', 0], ['Ew', 'Wasted energy ΔEw (×10³ dyn·s/cm²)', 1]
];
const shortName = (n: string) => n.replace('Healthy man (', 'M ').replace('Healthy woman (', 'F ').replace(' y)', '');
const KIND: Record<string, string> = {
  fitted: '<span class="kind k-fit" title="The model or rule was set from this data; the row shows it reproduces it. Not evidence of validity.">fitted to data</span>',
  data: '<span class="kind k-data" title="A prediction compared with published data the model was not set from.">prediction vs data</span>',
  typical: '<span class="kind k-typ" title="Compared with a textbook normal range, not a single cited dataset.">textbook range</span>',
  consistency: '<span class="kind k-con" title="Internal check that the code does what Methods says (definition, mass balance, theory).">consistency</span>'
};
const kindOf = (c: StudyCheck) => c.kind ?? (c.fitted ? 'fitted' : 'data');
const CHECK_HEAD = '<tr><th>Check</th><th>Type</th><th>Model</th><th>Reference</th><th>Source</th><th></th></tr>';
const checkRows = (cs: StudyCheck[]) => cs.map(c => `<tr><td>${c.what}</td><td>${KIND[kindOf(c)]}</td><td class="n">${c.model}</td><td>${c.reference}</td><td>${c.source}</td><td>${c.fitted ? '<span class="muted">target</span>' : V.study[c.verdict]}</td></tr>`).join('');
/** Pass / near / outside counts for the prediction-vs-data rows only. */
const dataScore = (cs: StudyCheck[]) => { const d = cs.filter(c => kindOf(c) === 'data'); const n = (v: string) => d.filter(c => c.verdict === v).length;
  return d.length ? `Predictions vs data: <span class="pass">${n('pass')} in range</span>, <span class="near">${n('near')} near</span>, <span class="fail">${n('fail')} outside</span> (of ${d.length}).` : 'No prediction-vs-data rows in this section.'; };

let validDone = false, eqDone = false;

export function renderValidation(): void {
  if (validDone) return; validDone = true;
  const r = runValidation(), s5 = runStudyValidation(), v3 = runV3Validation();
  $('#pane-valid').innerHTML = `
  <div class="card prose" style="max-width:none">
    <h2>1 · Formula checks against published numbers</h2>
    <p>Arithmetic re-computation of values reported in the source papers, using the same equations the simulator uses.</p>
    <div class="table-wrap"><table class="vt"><tr><th>Check</th><th>Computed</th><th>Reported</th><th>Unit</th><th></th></tr>
    ${r.formulas.map(x => `<tr><td>${x.check}</td><td class="n">${f(x.computed, x.reported < 2 ? 2 : 1)}</td><td class="n">${x.reported}</td><td>${x.unit}</td><td>${V.formula[x.verdict]}</td></tr>`).join('')}</table></div>
    <p class="fine">Fig. 3 does not report Ps − Pi directly; it is derived as AIx × aortic PP, which explains the small mismatch.</p>
    <h3>Townsend et al. 2015 — pulse pressure amplification for all six clinical cases</h3>
    <div class="table-wrap"><table class="vt"><tr><th>Case</th><th>Brachial BP</th><th>Central BP</th><th>Computed (bPP/cPP − 1)</th><th>Reported</th><th></th></tr>
    ${r.cases.map(c => `<tr><td>${c.name}</td><td class="n">${c.brachial.join('/')}</td><td class="n">${c.central.join('/')}</td><td class="n">${c.computed.toFixed(1)} %</td><td class="n">${c.reported} %</td><td>${V.case[c.verdict]}</td></tr>`).join('')}</table></div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>2 · Model vs published age trends</h2>
    <p>Nichols &amp; Singh 2002, Fig. 2 (healthy subjects aged 19, 42 and 83) compared with the simulator's Young (20 y), Middle-aged (45 y) and ISH (80 y) presets. The goal is the <b>direction and shape</b> of the trend; a single-reflection model will not match every absolute value.</p>
    <div class="table-wrap"><table class="vt"><tr><th>Variable</th><th>Paper 19 y</th><th>42 y</th><th>83 y</th><th>Model 20 y</th><th>45 y</th><th>80 y</th><th>Trend</th></tr>
    ${r.age.map(a => { const amp = a.variable.includes('Ampl'); return `<tr><td>${a.variable}</td>${a.paper.map(v => `<td class="n">${f(v, amp ? 1 : 0)}</td>`).join('')}${a.model.map(v => `<td class="n">${f(v, amp ? 2 : 0)}</td>`).join('')}<td>${V.age[a.verdict]}</td></tr>`; }).join('')}</table></div>
    <div class="note">Known limitation: invasive Δtp in youth (332 ms) is longer than the model's, because a single effective reflection site cannot capture the distal shift of reflection in young, compliant arteries. Pulse-pressure amplification falls from youth to middle age as published, but then plateaus near 1.2 instead of reaching 1.1: the model uses one fixed upper-limb transfer function, whereas the published decline also reflects changes in aortic–brachial transmission. Use the reflection-site position slider to explore the distal shift.</div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>3 · Drug effects vs Townsend et al. 2015, Table 1</h2>
    <p>Each long-term drug applied alone, at steady state, to the Essential-HTN (55 y) patient.</p>
    <div class="table-wrap"><table class="vt"><tr><th>Drug</th><th>Expected central SBP</th><th>Model ΔcSBP</th><th>Expected AIx</th><th>Model ΔAIx</th><th>Model Δ cuff SBP</th><th></th></tr>
    ${r.drugs.map(d => `<tr><td>${d.drug}</td><td>${d.expSBP}</td><td class="n">${f(d.dSBP)}</td><td>${d.expAIx}</td><td class="n">${f(d.dAIx)}</td><td class="n">${f(d.dCuffSBP)}</td><td>${V.drug[d.verdict]}</td></tr>`).join('')}</table></div>
    <p class="fine">Nitrates should have the largest AIx effect (↓↓↓↓): model nitrate ΔAIx ${f(r.nitrateLargest.nitrateDAIx)} vs next-largest ${f(r.nitrateLargest.nextLargest)} — ${r.nitrateLargest.verdict === 'pass' ? '<span class="pass">✓ largest</span>' : '<span class="near">not the largest</span>'}.</p>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>4 · Mechanistic predictions from the papers</h2>
    <div class="table-wrap"><table class="vt"><tr><th>Prediction</th><th>Source</th><th>Model result</th><th></th></tr>
    ${r.mechanisms.map(m => `<tr><td>${m.prediction}</td><td>${m.source}</td><td>${m.detail}</td><td>${V.mech[m.verdict]}</td></tr>`).join('')}</table></div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>5 · Healthy study profiles vs reference data (v2.1, refitted v2.5)</h2>
    <p class="fine"><b>How to read sections 5–8.</b> Each row has a type. Only <i>prediction vs data</i> rows test the model against evidence it was not built from. <i>Fitted to data</i> rows show a rule reproduces the numbers it was set from. <i>Textbook range</i> rows compare with a general normal range. <i>Consistency</i> rows check the code does what Methods says. The verdict for the last three types is not evidence that the model is clinically valid.</p>
    <p>${dataScore(s5.profiles.flatMap(p => p.checks))}</p>
    <p>Each profile is calibrated from sex, age, height and weight (aortic diameter, aortic PWV, stroke volume, arm PWV; see Methods §9). Two inputs were then fitted: SVR to Herbert's healthy cuff SBP and Γ to AIx, marked <i>fitted</i>; since v2.7 these fits also form the age curves the calibration uses at any age (Methods §16). Every other row is a model prediction compared with healthy-adult data it was not fitted to, cuff values with cuff data and device values with device data (Methods §15). "Near" means just outside the reference range.</p>
    <h3>Model outputs, all eight profiles</h3>
    <div class="table-wrap"><table class="vt"><tr><th>Output</th>${s5.profiles.map(p => `<th>${shortName(p.name)}</th>`).join('')}</tr>
    ${SUMMARY.map(([k, l, d]) => `<tr><td>${l}</td>${s5.profiles.map(p => `<td class="n">${(k === 'Ew' ? p.out[k] / 1000 : p.out[k]).toFixed(d)}</td>`).join('')}</tr>`).join('')}
    <tr><td><b>Checks: in range / near / outside</b></td>${s5.profiles.map(p => { const c = p.checks.filter(x => !x.fitted); const n = (v: string) => c.filter(x => x.verdict === v).length;
      return `<td class="n"><span class="pass">${n('pass')}</span> / <span class="near">${n('near')}</span> / <span class="fail">${n('fail')}</span></td>`; }).join('')}</tr></table></div>
    <p class="fine">M = man, F = woman, number = age. Heart rate 70 bpm in every profile. Inputs and the reference tables are on the Methods tab (§9).</p>
    ${s5.profiles.map(p => `<h3>${p.name}</h3><div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(p.checks)}</table></div>`).join('')}
    <div class="note">Known limitations, also listed in Methods §15: the women's profiles at 45 and 80 y amplify the pulse less than invasive data show (intra-arterial brachial − aortic SBP 2–4 vs 8.0 mmHg, a mostly male cohort); the fitted free-asymptote τ is short at 65–80 y (0.14–0.15 s); and the women's SVR index runs 20–29 % above Redfield 2005 at 45–80 y (Validation §11). Use these profiles for trends and comparisons between groups, and enter each subject's own height, weight, heart rate and measured values where you have them.</div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>6 · Heart rate to 180 bpm and diastolic decay (v2.1)</h2>
    <p>${dataScore([...s5.heartRate, ...s5.decay])}</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows([...s5.heartRate, ...s5.decay])}</table></div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>7 · Cardiac cycle diagram (v2.2)</h2>
    <p>${dataScore(s5.cycle)} The schematic curves are not derived from a dataset, so this section shows consistency and textbook ranges only.</p>
    <p>The Wiggers diagram combines the model's aortic pressure and flow with schematic LV, left-atrial and volume curves (Methods §12). These checks confirm the schematic parts stay consistent with the modelled beat and give normal timings. Default adult at 70 bpm; the last row at 180 bpm with cardiac output held.</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(s5.cycle)}</table></div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>8 · Physiologic response modes (v2.3)</h2>
    <p>Each mode's coefficients are set from published human data (Methods §13); the <i>fitted to data</i> rows confirm they reproduce those numbers. The <i>prediction vs data</i> rows test what the model then does with them. ${dataScore(s5.response)}</p>
    <p class="fine"><b>Where it misses, and why.</b> With pacing, the model's cuff SBP barely rises (Wilkinson 2000 found it rose) and its aortic PWV rises 0.6 m/s because PWV depends on pressure in the model (Wilkinson 2002 found no change, although the size of the pressure dependence itself matches other data, Validation §9). With exercise, stroke volume follows Pandey (+38 %) but MAP follows Wheatley, whose subjects' stroke volume rose only ≈ 4 %; the model therefore needs a larger fall in SVR than Wheatley measured, and its intra-arterial diastolic pressure falls (−8 / −21 mmHg) where Wheatley's stayed about level. Treat exercise diastolic pressure above ≈ 130 bpm with caution.</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(s5.response)}</table></div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>9 · Model review: pressure-dependent stiffness, ejection time and τ (v2.4–2.5)</h2>
    <p>Checks added after an outside review of the model (Methods §14). ${dataScore(s5.laws)}</p>
    <p class="fine">Pressure-dependent stiffness is why, at a fixed stroke volume and SVR, raising heart rate raises MAP, PWV and the decay rate together: the measured slopes say the model's coupling is, if anything, on the gentle side. The last row is a known limitation: with diastole heading toward the zero-flow pressure, the waveform's free-asymptote fit comes out at about half of τ′ (Methods §15).</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(s5.laws)}</table></div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>10 · Pacing benchmark: Wilkinson 2000, Table 2</h2>
    <p>Changes from 60 to 100 bpm in 22 pacemaker patients (mean age 63), against the 65-year-old man in Pacing mode, measured as the study measured (cuff; cuff-calibrated device). Changes are compared rather than absolute values because the populations differ. ${dataScore(s5.wilkinson)}</p>
    <p class="fine">Diastolic pressure matches. The misses share one pattern: in the patients the forward wave's height (P1 − DBP) stayed level and the brachial pulse followed it (PPP : (P1 − CDBP) ≈ 1.7–1.8 throughout), so only the reflected augmentation fell. In the model the forward wave shrinks with stroke volume, which lowers cuff and central SBP. Cardiac output was not measured. In bradycardic pacemaker patients it rises with pacing rate (+35 % from 60 to 90 bpm; Yokota 2023), unlike normal hearts (Ross 1965; Parker 1971). Given Yokota's stroke volumes the model reproduces these patients' central SBP (+2 vs +3 mmHg) and forward-wave height (+1 vs +2 mmHg), so most of the gap is the population, not the arteries (Methods §15).</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(s5.wilkinson)}</table></div>
    <h3>The same benchmark with the ventricle (v3 stage 6)</h3>
    <p>Pacing mode with <b>Heart model → Ventricle (v3)</b>: stroke volume is an output and EDV falls with rate so that cardiac output stays as in Ross 1965. ${dataScore(s5.wilkinsonV3)}</p>
    <p class="fine">The ventricle moves the pressure results toward the patients (cuff SBP −4 → −1 mmHg, central SBP −6 → −3, forward-wave height −12 → −11, against +9, +3 and +2), because its stroke volume and ejection respond to the shorter cycle rather than being prescribed. Ejection duration now falls more than measured (−94 vs −51 ms): at a fixed preload the ventricle's ejection time follows Weissler (328 → 250 ms from 60 to 100 bpm), but holding cardiac output constant lowers stroke volume 39 %, and a smaller stroke ejects for a shorter time. Both models point to the same cause: these bradycardic pacemaker patients raised cardiac output with pacing (Yokota 2023), where normal hearts hold it constant.</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(s5.wilkinsonV3)}</table></div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>11 · Age trends across the study profiles (v2.7)</h2>
    <p>Trends from 25 to 80 y compared with the aging evidence (Methods §16). Evidence on several of these is mixed by method and study design; the rows say which study the model is held to. ${dataScore(s5.aging)}</p>
    <p class="fine">The MAP rows are a known limitation: the 65-year-old man's MAP is 8 mmHg below the 45-year-old's (women 4 mmHg), where the data describe a plateau. Calibrating stroke volume to WASE Doppler data (flat with age) widened this to 8–9 mmHg and was reverted (Methods §16).</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(s5.aging)}</table></div>
  </div>
  <div class="card prose" style="max-width:none">
    <h2>12 · Ventricle model (v3): the eight study profiles</h2>
    <p>With <b>Heart model → Ventricle (v3)</b> aortic flow is no longer prescribed: a time-varying elastance left ventricle ejects into the same arterial tree (Methods §17). Each profile's E<sub>es</sub> was fitted to its stroke volume, and its arteriolar radius and reflection to cuff SBP and AIx, as in v2, so those three rows are targets. Everything else (LVEDP, dP/dt, τ, IVRT, EF, E<sub>a</sub>/E<sub>es</sub>) is a model output. ${dataScore(v3.profiles.flatMap(p => p.checks))}</p>
    <h3>Model outputs, all eight profiles</h3>
    <div class="table-wrap"><table class="vt"><tr><th>Profile</th><th>E<sub>es</sub> (mmHg/mL)</th><th>E<sub>a</sub>/E<sub>es</sub></th><th>EDV / ESV (mL)</th><th>EF (%)</th><th>LVEDP (mmHg)</th><th>LV peak (mmHg)</th><th>dP/dt max</th><th>dP/dt min</th><th>τ (ms)</th><th>IVCT / IVRT (ms)</th><th>LVET (ms)</th></tr>
    ${v3.profiles.map(({ name, r }) => `<tr><td>${shortName(name)}</td><td class="n">${f(r.lvp.ees, 2)}</td><td class="n">${f(r.ea / r.lvp.ees, 2)}</td><td class="n">${f(r.edv, 0)} / ${f(r.esv, 0)}</td><td class="n">${f(r.ef * 100, 0)}</td><td class="n">${f(r.lvedp, 1)}</td><td class="n">${f(r.lvsp, 0)}</td><td class="n">${f(r.dpdtMax, 0)}</td><td class="n">${f(r.dpdtMin, 0)}</td><td class="n">${f(r.tau * 1000, 0)}</td><td class="n">${f(r.ivct * 1000, 0)} / ${f(r.ivrt * 1000, 0)}</td><td class="n">${f(r.lvet * 1000, 0)}</td></tr>`).join('')}
    </table></div>
    <h3>Trends with age</h3>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(v3.trends)}</table></div>
    <h3>Aging compared with Maksuti et al. 2016 (elastance ventricle + Windkessel)</h3>
    <p class="fine">Maksuti 2016 used the same type of ventricle with a 4-element Windkessel (no wave reflection, heart rate fixed at 67 bpm), prescribed arterial aging (compliance ÷ 4, resistance +5 % per decade from 20 to 80 y) and computed cardiac aging with two rules: E<sub>es</sub> and E<sub>ed</sub> rise with systolic pressure (wall stress held constant) and LVEDP rises so EDV stays constant. Comparison only: nothing in Pulse Lab is fitted to it. Rows marked “typical” differ from Maksuti by design, for the reason given (Methods §17). ${dataScore(v3.maksuti)}</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(v3.maksuti)}</table></div>
    <h3>Drugs on the ventricle (v3 stage 5): Healthy man (45 y), one full dose, Independent mode</h3>
    <p class="fine">Rows marked “fitted” are the drug's input value set from that study; the others are outputs. ${dataScore(v3.drugs)}</p>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(v3.drugs)}</table></div>
    <h3>Heart rate, pacing and exercise with the ventricle</h3>
    <div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(v3.rate)}</table></div>
    ${v3.profiles.map(p => `<h3>${p.name}</h3><div class="table-wrap"><table class="vt">${CHECK_HEAD}${checkRows(p.checks)}</table></div>`).join('')}
    <p class="fine">Known misses: the 25-year-old man's AIx is above Janner 2010 because his reflection coefficient is at its floor, and his DBP is high; women's SVRI at 65–80 y is above Redfield 2005. IVRT is long (≈ 105 ms young, 119–129 ms at 65–80 y): with the v3.2 relaxation and an LA pressure of 8 mmHg, LV pressure takes τ·ln(P<sub>closure</sub>/P<sub>LA</sub>) ≈ 2.5 τ to fall to LA pressure; in women −dP/dt gets slightly faster with age because end-systolic pressure rises. The MAP dip after midlife persists (men −5, women −2.5 mmHg), smaller than with the v2 heart. In pacing mode EF falls with rate (no force–frequency effect in the model), where it stays unchanged in normal hearts. Esmolol's contractility fall comes from patients with LV hypertrophy and may overstate the effect in healthy hearts. Absolute dP/dt values should be read as ± 200 mmHg/s: the elastance model has no separate force–velocity or load-dependent relaxation terms.</p>
  
  </div>
  <div class="card prose" style="max-width:none">
    <h2>13 · LV dP/dt max, dP/dt min and LVEDP: health and disease (v3.2)</h2>
    <p>Reference ranges from Dr L. Mulligan's summary for the lab: approximate resting values in adult humans, meant as physiological working ranges rather than diagnostic reference intervals, with considerable overlap between disease groups. Since v3.2 the ventricle is calibrated so the healthy study profiles fall in the normal rows (the profiles' own checks are in §12). Model values are shown in <b>bold</b> where a healthy profile falls in a row; the disease rows are reference only, and the model has no disease presets yet.</p>
    <div class="table-wrap"><table class="vt"><tr><th>Population</th><th>dP/dt max (mmHg/s)</th><th>dP/dt min (mmHg/s)</th><th>LVEDP (mmHg)</th><th>Model healthy profiles</th></tr>
    ${LV_POPULATIONS.map(pop => {
      const mine = pop.healthy ? v3.profiles.filter(({ name }) => healthyRangeFor(Number(name.match(/\((\d+) y\)/)![1])).key === pop.key) : [];
      const inR = (v: number, r: LVRange) => v >= r.lo && v <= r.hi;
      const cell = mine.length ? mine.map(({ name, r }) => {
        const ok = inR(r.dpdtMax, pop.dpdtMax) && inR(r.dpdtMin, pop.dpdtMin) && inR(r.lvedp, pop.lvedp);
        return `${shortName(name)}: <b>${f(r.dpdtMax, 0)} / ${f(r.dpdtMin, 0)} / ${f(r.lvedp, 1)}</b> ${ok ? '<span class="pass">✓</span>' : '<span class="near">≈</span>'}`;
      }).join('<br>') : '—';
      return `<tr><td>${pop.healthy ? `<b>${pop.label}</b>` : pop.label}</td><td class="n">${fmtRange(pop.dpdtMax)}</td><td class="n">${fmtRange(pop.dpdtMin, true)}</td><td class="n">${fmtRange(pop.lvedp)}</td><td class="fine">${cell}</td></tr>`;
    }).join('')}
    </table></div>
    <p class="fine">Model values are dP/dt max / dP/dt min / LVEDP at 70 bpm. “Healthy older adult” is applied from ${OLDER_FROM_AGE} y (the summary gives no age). ✓ all three in range; ≈ at least one just outside.</p>
    <h3>Published invasive measurements</h3>
    <div class="table-wrap"><table class="vt"><tr><th>Group</th><th>dP/dt max (mmHg/s)</th><th>dP/dt min (mmHg/s)</th><th>LVEDP (mmHg)</th></tr>
    ${LV_PUBLISHED.map(x => `<tr><td>${x.group}${x.n ? ` (n = ${x.n})` : ''}</td><td class="n">${x.dpdtMax}${x.dpdtMaxSd ? ` ± ${x.dpdtMaxSd}` : ''}</td><td class="n">${x.dpdtMin != null ? `${x.dpdtMin}${x.dpdtMinSd ? ` ± ${x.dpdtMinSd}` : ''}` : '—'}</td><td class="n">${x.lvedp != null ? `${x.lvedp}${x.lvedpSd ? ` ± ${x.lvedpSd}` : ''}` : '—'}</td></tr>`).join('')}
    </table></div>
    <p class="fine">Source: ${LV_REFERENCE_SOURCE}. The individual studies behind section 3 are listed in that summary.</p>
</div>`;
}

export function renderMethods(): void {
  if (eqDone) return; eqDone = true;
  $('#pane-eq').innerHTML = methodsHtml();
}
