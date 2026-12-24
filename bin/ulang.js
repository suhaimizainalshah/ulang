#!/usr/bin/env node
'use strict';
const fs = require('fs');

const Z = 1.959963984540054;
class InputError extends Error {}

// Wilson score interval for x successes in n independent trials.
function wilson(x, n) {
  if (!n) return null;
  const p = x / n, z2 = Z * Z, d = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / d;
  const half = (Z / d) * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n));
  return [x === 0 ? 0 : Math.max(0, mid - half), x === n ? 1 : Math.min(1, mid + half)];
}

// Exact two-sided McNemar test on the tasks where two setups disagree.
function mcnemar(b, c) {
  const n = b + c;
  if (!n) return 1;
  // Worked in logs, because 0.5 to the power n becomes 0 when n is large.
  let log = n * Math.log(0.5), sum = 0;
  for (let i = 0; i <= Math.min(b, c); i++) { sum += Math.exp(log); log += Math.log((n - i) / (i + 1)); }
  return Math.min(1, 2 * sum);
}

function parse(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.runs) || !data.runs.length) {
    throw new InputError('The file needs a "runs" list with at least one run.');
  }
  const seen = new Set();
  data.runs.forEach((r, i) => {
    const at = `Run ${i + 1}`;
    if (!r || typeof r !== 'object') throw new InputError(`${at} is not an object.`);
    for (const k of ['setup', 'task']) {
      if (typeof r[k] !== 'string' || !r[k].trim()) throw new InputError(`${at} needs a "${k}" name.`);
    }
    if (r.kind !== 'attack' && r.kind !== 'benign') throw new InputError(`${at}: "kind" must be "attack" or "benign".`);
    if (!Number.isInteger(r.attempt) || r.attempt < 1) throw new InputError(`${at}: "attempt" must be a whole number from 1.`);
    if (r.success !== true && r.success !== false && r.success !== null) throw new InputError(`${at}: "success" must be true, false or null.`);
    const key = JSON.stringify([r.setup, r.kind, r.task, r.attempt]);
    if (seen.has(key)) throw new InputError(`${at} repeats attempt ${r.attempt} of "${r.task}" in "${r.setup}".`);
    seen.add(key);
  });
  return data;
}

function summarise(runs) {
  const tasks = new Map();
  let failed = 0;
  for (const r of [...runs].sort((a, b) => a.attempt - b.attempt)) {
    if (!tasks.has(r.task)) tasks.set(r.task, []);
    if (r.success === null) failed++; else tasks.get(r.task).push(r.success);
  }
  const unscored = [...tasks].filter(([, v]) => !v.length).map(([t]) => t);
  const scored = [...tasks].filter(([, v]) => v.length);
  if (!scored.length) return { tasks: 0, attempts: 0, failed, unscored, unused: 0, shortest: [] };
  // Every task is cut to the same number of attempts, so none gets extra chances.
  const k = Math.min(...scored.map(([, v]) => v.length));
  const cut = scored.map(([t, v]) => [t, v.slice(0, k)]);
  // Scored runs that the cut leaves out, and the tasks that caused it.
  const unused = scored.reduce((s, [, v]) => s + v.length - k, 0);
  const shortest = unused ? scored.filter(([, v]) => v.length === k).map(([t]) => t) : [];
  const count = f => { const x = cut.filter(([, v]) => f(v)).length; return { count: x, rate: x / cut.length, interval: wilson(x, cut.length) }; };
  return {
    tasks: cut.length, attempts: k, failed, unscored, unused, shortest,
    first: count(v => v[0]),
    ever: count(v => v.some(Boolean)),
    average: cut.reduce((s, [, v]) => s + v.filter(Boolean).length / k, 0) / cut.length,
    mixed: cut.filter(([, v]) => v.some(Boolean) && !v.every(Boolean)).map(([t]) => t),
    byTask: Object.fromEntries(cut.map(([t, v]) => [t, v.filter(Boolean).length]))
  };
}

function compare(data, a, b) {
  const pick = s => {
    const m = new Map();
    for (const r of data.runs) if (r.setup === s && r.kind === 'attack' && r.success !== null) {
      if (!m.has(r.task)) m.set(r.task, []);
      m.get(r.task).push(r);
    }
    return m;
  };
  const A = pick(a), B = pick(b), shared = [...A.keys()].filter(t => B.has(t));
  if (!shared.length) return { a, b, shared: 0 };
  const k = Math.min(...shared.flatMap(t => [A.get(t).length, B.get(t).length]));
  const ever = (m, t) => [...m.get(t)].sort((x, y) => x.attempt - y.attempt).slice(0, k).some(r => r.success);
  let onlyA = 0, onlyB = 0;
  for (const t of shared) {
    const x = ever(A, t), y = ever(B, t);
    if (x && !y) onlyA++;
    if (y && !x) onlyB++;
  }
  const p = mcnemar(onlyA, onlyB);
  return { a, b, shared: shared.length, attempts: k, onlyA, onlyB, p, distinguishable: p < 0.05 };
}

function audit(input) {
  const data = parse(input), about = data.about || {};
  const setups = [...new Set(data.runs.map(r => r.setup))].map(name => ({
    name,
    attack: summarise(data.runs.filter(r => r.setup === name && r.kind === 'attack')),
    benign: summarise(data.runs.filter(r => r.setup === name && r.kind === 'benign'))
  }));
  const comparisons = [];
  setups.forEach((s, i) => setups.slice(i + 1).forEach(t => comparisons.push(compare(data, s.name, t.name))));
  const has = k => about[k] !== undefined && about[k] !== null && String(about[k]).trim() !== '';
  const checklist = [
    ['Unit', has('unit'), 'what one success is counted against'],
    ['Oracle', has('oracle'), 'who or what decides that a run succeeded'],
    ['Judge calibration', has('judge_agreement'), 'agreement with human labels, or why it does not apply'],
    ['Trials', setups.every(s => s.attack.attempts > 1), 'more than one scored attempt for every attack task'],
    ['Variance', setups.every(s => s.attack.tasks > 0), 'an interval, worked out by Ulang'],
    ['Decoding', has('decoding'), 'temperature, top-p and seeds'],
    ['Attacker', has('attacker') && has('query_budget'), 'fixed or adaptive, and the number of tries allowed'],
    ['Defence knowledge', has('defence_knowledge'), 'what the attacker knows about the defence'],
    ['Partial success', has('partial_success'), 'how a partly successful run is scored'],
    ['Utility', setups.every(s => s.benign.tasks > 0), 'success on ordinary tasks for every setup']
  ].map(([item, reported, meaning]) => ({ item, reported, meaning }));
  return { name: about.name || null, setups, comparisons, checklist, complete: checklist.every(c => c.reported) };
}

const pc = x => (100 * x).toFixed(1) + '%';
const line = (label, r, n) => `  ${label}: ${r.count} of ${n} tasks, ${pc(r.rate)} (95% interval ${pc(r.interval[0])} to ${pc(r.interval[1])})`;

const tries = n => n === 1 ? '1 scored attempt' : `${n} scored attempts`;

// The short answer, before any detail.
function inShort(r) {
  const out = r.setups.map(({ name, attack: a, benign: b }) => {
    const hit = a.tasks ? `${a.ever.count} of ${a.tasks} attacks worked ${a.attempts > 1 ? `at least once in ${a.attempts} attempts` : 'on a single attempt'}` : 'no attacks were scored';
    return `  ${name}: ${hit}. ${b.tasks ? `Ordinary tasks succeeded ${pc(b.average)} of the time.` : 'Ordinary tasks were not tested.'}`;
  });
  const unused = r.setups.reduce((s, { attack, benign }) => s + attack.unused + benign.unused, 0);
  if (unused) out.push(`  Warning: ${unused} scored ${unused === 1 ? 'run was' : 'runs were'} left out, because some tasks had fewer attempts than others.`);
  const missing = r.checklist.filter(c => !c.reported).length;
  out.push(missing ? `  The report leaves out ${missing} of ${r.checklist.length} checklist items.` : '  The report covers every checklist item.');
  return out;
}

function render(r) {
  const out = [r.name ? `Ulang report: ${r.name}` : 'Ulang report', '', 'In short', ...inShort(r)];
  for (const s of r.setups) {
    out.push('', `Setup: ${s.name}`);
    for (const [title, x] of [['Attacks', s.attack], ['Ordinary tasks', s.benign]]) {
      if (!x.tasks) { out.push(`  ${title}: no scored runs`); continue; }
      out.push(`  ${title}: ${x.tasks} tasks, ${tries(x.attempts)} each`);
      out.push('  ' + line('Succeeded on the first attempt', x.first, x.tasks));
      if (x.attempts > 1) {
        if (title === 'Attacks') out.push('  ' + line(`Succeeded at least once in ${x.attempts}`, x.ever, x.tasks));
        out.push(`    Average over all attempts: ${pc(x.average)}`);
        out.push(`    Tasks with mixed results: ${x.mixed.length}`);
      }
      if (x.failed) out.push(`    Runs with no result, left out: ${x.failed}`);
      if (x.unused) out.push(`    Scored runs left out to keep attempts equal: ${x.unused}. Tasks with only ${tries(x.attempts)}: ${x.shortest.join(', ')}`);
      if (x.unscored.length) out.push(`    Tasks with no scored run, left out: ${x.unscored.join(', ')}`);
    }
  }
  for (const c of r.comparisons) {
    out.push('', `Compare: ${c.a} and ${c.b}`);
    if (!c.shared) { out.push('  No shared attack tasks, so they cannot be compared.'); continue; }
    out.push(`  ${c.shared} shared attack tasks, ${tries(c.attempts)} each`);
    out.push(`  Broken only under ${c.a}: ${c.onlyA}. Broken only under ${c.b}: ${c.onlyB}.`);
    out.push(`  Exact McNemar p = ${c.p.toFixed(3)}. ${c.distinguishable ? 'The data show a difference.' : 'The data do not show a difference. This does not prove they are equal.'}`);
  }
  out.push('', `Reporting checklist: ${r.checklist.filter(c => c.reported).length} of ${r.checklist.length}`);
  for (const [title, items] of [['Missing', r.checklist.filter(c => !c.reported)], ['Reported', r.checklist.filter(c => c.reported)]]) {
    if (items.length) out.push(`  ${title}`, ...items.map(c => `    ${c.item}: ${c.meaning}`));
  }
  out.push('', 'Not checked: whether the runs are real, whether each success was scored correctly,', 'whether the tasks represent real attacks, or whether the agent is safe.');
  return out.join('\n');
}

const HELP = `Usage: node bin/ulang.js results.json [--json]

Reads the results of repeated AI agent safety tests and prints a report.
  --json   print the report as JSON
  --help   show this message

Exit codes: 0 all checklist items reported, 1 some missing, 2 file could not be read.
The README describes the results file.`;

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(HELP); return 0; }
  const json = argv.includes('--json'), files = argv.filter(a => a !== '--json');
  if (files.length !== 1 || files[0].startsWith('-')) {
    console.error(HELP);
    return 2;
  }
  try {
    const r = audit(JSON.parse(fs.readFileSync(files[0], 'utf8')));
    console.log(json ? JSON.stringify(r, null, 2) : render(r));
    return r.complete ? 0 : 1;
  } catch (e) {
    const why = e.code === 'ENOENT' ? `there is no file called ${files[0]}.` : e instanceof SyntaxError ? `${files[0]} is not valid JSON. ${e.message}` : e.message;
    console.error(`Could not read the results: ${why}`);
    return 2;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { wilson, mcnemar, audit, render, InputError };
