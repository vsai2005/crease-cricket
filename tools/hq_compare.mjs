import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Redirect hq_bench.mjs pass4 candidate candidate pass4 to a log, then pass its path here.
const bytes = readFileSync(process.argv[2]);
const log = bytes.toString(bytes[0] === 255 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '');
const tiers = ['performance', 'balanced', 'ultra'];
const report = {};
for (const tier of tiers) {
  const groups = [];
  for (const line of log.split(/\r?\n/)) {
    const [version, name, data] = line.split(' ');
    if (name !== tier) continue;
    if (line.includes('stadium.ts')) {
      groups.push({version, samples: []});
      continue;
    }
    const sample = JSON.parse(data);
    assert.equal(version, groups.at(-1).version);
    assert.equal(sample.scale, .7);
    assert(sample.frames > 0 && sample.calls > 0 && sample.triangles > 0);
    groups.at(-1).samples.push(sample);
  }
  assert.deepEqual(groups.map(g => g.version), ['pass4','candidate','candidate','pass4']);
  const n = groups[0].samples.length;
  assert(n >= 6 && groups.every(g => g.samples.length === n), 'Incomplete timing blocks');
  const totals = groups.map(g => g.samples.reduce((sum,s) => sum + s.frames, 0));
  const baseline = totals[0]+totals[3], current = totals[1]+totals[2];
  report[tier] = {windows:2*n, totals, baseline, current, percent:+(100*(current/baseline-1)).toFixed(2),
    triangles:groups.slice(0,2).map(g => g.samples[0].triangles)};
  if (current < baseline) process.exitCode = 1;
}
console.log(JSON.stringify(report,null,2));
