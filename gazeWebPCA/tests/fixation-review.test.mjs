import assert from "node:assert/strict";
import {buildFixationReview, fixationPlot, replacementSamples} from "../fixation-review.js";
import {DENSE_CALIBRATION_POINTS as targets} from "../gaze-core.js";

const samples = targets.flatMap(([x, y], id) => Array.from({length: 12}, (_, i) => ({x, y, f: [id / 20 + i / 1000, id / 20, id / 30, id / 30], q: .9})));
const report = buildFixationReview(samples, targets, (_f, sample) => ({x: sample.x + (sample.x === .5 && sample.y === .5 ? .1 : .01), y: sample.y}), {width: 1000, height: 500});
assert.equal(report.groups.length, 17);
assert.equal(report.rows[0].count, 12);
assert.equal(report.groups[0].points[2].x, .001);
assert.ok(Math.abs(report.rows[0].rmsPx - 100) < 1e-9);
assert.equal(report.worst, 0, "worst ranks actual per-target fit RMS");
for (const failedCount of [12, 5]) {
  let seen = 0;
  const incomplete = buildFixationReview(samples, targets, (_f, sample) => {
    if (sample.x === .9 && sample.y === .88 && seen++ < failedCount) return null;
    return {x: sample.x, y: sample.y};
  });
  assert.equal(incomplete.rows[2].predictionCount, 12 - failedCount);
  assert.equal(incomplete.worst, 2, "zero/partial prediction coverage takes priority over complete good fits");
}
const malformed = buildFixationReview([{x: .5, y: .5, f: [NaN, 0, 0, 0]}], targets, () => {throw new Error("unavailable");});
assert.equal(malformed.rows[0].count, 0);
assert.equal(malformed.rows[0].rmsPx, null);
assert.equal(malformed.worst, null);
assert.match(fixationPlot(malformed, 0), /No captured/);
assert.match(fixationPlot({groups: [null, {points: "invalid"}]}), /No captured/);
assert.throws(() => buildFixationReview(null, targets), /must be arrays/);

const newSamples = Array.from({length: 12}, () => ({x: .5, y: .5, f: [.9, .9, .1, .1]}));
const before = JSON.stringify(samples), replaced = replacementSamples(samples, targets, 0, newSamples);
assert.equal(replaced.length, samples.length);
assert.equal(JSON.stringify(samples), before, "repeat is nonmutating");
assert.deepEqual(replaced.filter(s => s.x !== .5 || s.y !== .5), samples.filter(s => s.x !== .5 || s.y !== .5));
assert.equal(replaced.filter(s => s.x === .5 && s.y === .5).length, 12);
newSamples[0].f[0] = 0;
assert.equal(replaced.at(-12).f[0], .9, "replacement owns feature arrays");
assert.throws(() => replacementSamples(samples, targets, 0, newSamples.slice(1)), /12 finite/);
assert.throws(() => replacementSamples(samples, targets, 0, newSamples.map(s => ({...s, x: .7}))), /selected target/);
assert.throws(() => replacementSamples(samples, targets, 0, newSamples.map(s => ({...s, f: [1, 2, 3, NaN]}))), /finite/);
assert.throws(() => replacementSamples(samples, targets, -1, newSamples), /selection/);

const coincident = buildFixationReview(samples.map(s => ({...s, f: [.5, .5, 0, 0]})), targets);
const svg = fixationPlot(coincident, 16);
assert.equal((svg.match(/data-dot=/g) || []).length, 17);
assert.ok(!/NaN|Infinity|undefined/.test(svg));
assert.equal(new Set([...svg.matchAll(/<g data-dot="\d+"[^]*?<circle cx="([^"]+)" cy="([^"]+)" r="11"/g)].map(m => `${m[1]},${m[2]}`)).size, 17, "coincident clusters retain selectable labels");
assert.equal(new Set([...svg.matchAll(/hsl\([^)]*\)/g)].map(m => m[0])).size, 17);
for (const [id,[x,y]] of targets.entries()) {
  for (const plot of [svg, fixationPlot(report, 0)]) {
    const marker = plot.split(`<g data-dot="${id}"`)[1].split("</g>")[0];
    assert.ok(marker.includes(`<circle cx="${600*x}" cy="${340*y}" r="11"`), "target stays at its calibration location");
  }
}
const noPrediction = buildFixationReview(samples, targets, () => ({x: NaN, y: 0}));
assert.ok(noPrediction.rows.every(row => row.rmsPx === null));
assert.notEqual(noPrediction.worst, null, "feature spread remains available without predictions");
const shuffledTargets = [[1, 1], [0, 0], [1, 0], [.5, 0], [0, 1]];
const topology = buildFixationReview(shuffledTargets.map(([x, y]) => ({x, y, f: [x, x, y, y]})), shuffledTargets);
const topologySvg = fixationPlot(topology);
const edges = [...topologySvg.matchAll(/class="cluster-neighbor" data-from="(\d+)" data-to="(\d+)" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g)];
assert.deepEqual(edges.map(match => `${match[1]}-${match[2]}`).sort(), ["1-3", "1-4", "2-0", "3-2", "4-0"].sort(), "neighbors follow horizontal/vertical screen topology despite capture order");
assert.ok(edges.every(match => match.slice(3).every(value => Number.isFinite(Number(value)))));
topology.groups[3].points = [];
assert.ok(!/data-from="1" data-to="2"/.test(fixationPlot(topology)), "missing immediate clusters do not invent a longer adjacency");
const offsetPlot = fixationPlot(buildFixationReview(samples, targets, () => ({x:.8,y:.2})));
assert.equal((offsetPlot.match(/class="gaze-sample" cx="480.00" cy="68.00"/g)||[]).length, samples.length);
assert.ok(!fixationPlot(noPrediction).includes('class="gaze-sample"'));
console.log("fixation review tests passed");
