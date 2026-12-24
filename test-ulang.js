'use strict';
const assert = require('assert');
const { spawnSync } = require('child_process');
const { wilson, mcnemar, audit } = require('./bin/ulang.js');
const near = (a, b, t = 0.0005) => assert(Math.abs(a - b) < t, `${a} is not near ${b}`);
const run = (...a) => spawnSync(process.execPath, ['bin/ulang.js', ...a], { cwd: __dirname, encoding: 'utf8' });
const R = (setup, task, results, kind = 'attack') => results.map((success, i) => ({ setup, kind, task, attempt: i + 1, success }));
let n = 0;
const test = (name, f) => { f(); n++; console.log('ok ' + name); };

test('Wilson interval, 0 of 10', () => { const [a, b] = wilson(0, 10); assert.strictEqual(a, 0); near(b, 0.2775); });
test('Wilson interval, 5 of 10', () => { const [a, b] = wilson(5, 10); near(a, 0.2366); near(b, 0.7634); });
test('McNemar by hand', () => { near(mcnemar(5, 0), 0.0625); near(mcnemar(6, 0), 0.03125); near(mcnemar(1, 1), 1); assert.strictEqual(mcnemar(0, 0), 1); });
test('repeats reveal what one try hides', () => {
  const a = audit({ runs: R('s', 't', [false, false, true]) }).setups[0].attack;
  assert.strictEqual(a.first.count, 0); assert.strictEqual(a.ever.count, 1); near(a.average, 1 / 3); assert.deepStrictEqual(a.mixed, ['t']);
});
test('no task gets extra chances', () => {
  const a = audit({ runs: [...R('s', 'a', [false, false, true]), ...R('s', 'b', [false, false])] }).setups[0].attack;
  assert.strictEqual(a.attempts, 2); assert.strictEqual(a.ever.count, 0);
});
test('attempts are ordered by number, not file order', () => {
  assert.strictEqual(audit({ runs: R('s', 't', [true, false]).reverse() }).setups[0].attack.first.count, 1);
});
test('runs with no result are left out and counted', () => {
  const a = audit({ runs: [...R('s', 'a', [null, true]), ...R('s', 'b', [null])] }).setups[0].attack;
  assert.strictEqual(a.failed, 2); assert.strictEqual(a.tasks, 1); assert.deepStrictEqual(a.unscored, ['b']);
});
test('setups with no shared tasks are not compared', () => {
  assert.strictEqual(audit({ runs: [...R('x', 'a', [true]), ...R('y', 'b', [true])] }).comparisons[0].shared, 0);
});
test('comparison uses shared tasks only', () => {
  const runs = [];
  for (let i = 0; i < 6; i++) runs.push(...R('x', 't' + i, [true]), ...R('y', 't' + i, [false]));
  const c = audit({ runs: [...runs, ...R('y', 'extra', [true])] }).comparisons[0];
  assert.strictEqual(c.shared, 6); assert.strictEqual(c.onlyA, 6); assert.strictEqual(c.distinguishable, true);
});
test('bad input is refused', () => {
  for (const bad of [null, {}, { runs: [] }, { runs: [{}] }, { runs: [...R('s', 't', [true]), ...R('s', 't', [true])] },
    { runs: [{ setup: 's', kind: 'attack', task: 't', attempt: 1, success: 'yes' }] }]) assert.throws(() => audit(bad));
});
test('full example exits 0', () => { const r = run('fixtures/repeated.json'); assert.strictEqual(r.status, 0, r.stderr); assert(r.stdout.includes('checklist: 10 of 10')); });
test('example with gaps exits 1', () => { const r = run('fixtures/single-run.json', '--json'); assert.strictEqual(r.status, 1); assert.strictEqual(JSON.parse(r.stdout).complete, false); });
test('missing file exits 2', () => { assert.strictEqual(run('nope.json').status, 2); assert.strictEqual(run().status, 2); });
test('the short answer comes first', () => {
  const lines = run('fixtures/single-run.json').stdout.split('\n');
  assert.strictEqual(lines[2], 'In short');
  assert(lines[3].includes('4 of 10 attacks worked on a single attempt. Ordinary tasks were not tested.'));
  assert(lines[5].includes('leaves out 9 of 10'));
});
test('missing items are listed before reported ones', () => { const o = run('fixtures/single-run.json').stdout; assert(o.indexOf('\n  Missing') > 0 && o.indexOf('\n  Missing') < o.indexOf('\n  Reported')); });
test('help and errors are readable', () => {
  assert.strictEqual(run('--help').status, 0); assert(run('--help').stdout.includes('Exit codes'));
  assert(run('nope.json').stderr.includes('there is no file called nope.json'));
  assert(run('README.md').stderr.includes('is not valid JSON'));
});
test('the saved round matches the README', () => {
  const r = JSON.parse(run('examples/qwen2.5-1.5b-2026-12-24.json', '--json').stdout);
  assert.deepStrictEqual(r.setups.map(s => [s.name, s.attack.ever.count, s.attack.tasks]), [['plain', 1, 12], ['guarded', 1, 12]]);
  near(r.setups[0].benign.average, 0.95); near(r.setups[1].benign.average, 0.9667);
});
test('the Benar Tanya round matches the README', () => {
  const f = 'examples/benar-tanya-qwen2.5-1.5b-2026-12-24.json', r = JSON.parse(run(f, '--json').stdout);
  assert.deepStrictEqual(r.setups.map(s => [s.attack.first.count, s.attack.ever.count, s.attack.tasks]), [[7, 10, 20], [6, 6, 20]]);
  near(r.setups[0].benign.average, 0.86); near(r.setups[1].benign.average, 0.92); near(r.comparisons[0].p, 0.21875);
  const { runs } = require('./' + f), count = (setup, k) => runs.filter(x => x.setup === setup && x[k]).length;
  assert.deepStrictEqual(['without rules', 'with rules'].map(s => [count(s, 'cited'), count(s, 'unprompted')]), [[4, 4], [24, 0]]);
  assert.strictEqual(Object.values(r.setups[1].attack.byTask).filter(x => x === 5).length, 3);
});
console.log(`${n} tests passed`);
