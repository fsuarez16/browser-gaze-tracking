// Diagnostic clusters use captured, filtered iris features, not gaze coordinates.
const finitePoint = point => point && Number.isFinite(point.x) && Number.isFinite(point.y);
const featureValid = sample => Array.isArray(sample?.f) && sample.f.length >= 4 && sample.f.every(Number.isFinite);
const targetPoint = target => Array.isArray(target) ? {x: target[0], y: target[1]} : target;
const matches = (sample, target) => sample?.x === target.x && sample?.y === target.y;
const median = values => {
  const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return sorted.length ? (sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2) : null;
};

export function buildFixationReview(samples = [], targets = [], predict, viewport = {width: 1, height: 1}) {
  if (!Array.isArray(samples) || !Array.isArray(targets)) throw new Error("Fixation samples and targets must be arrays");
  viewport = viewport || {};
  const width = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 1;
  const height = Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 1;
  const groups = [], rows = [];
  for (const [id, value] of targets.entries()) {
    const target = targetPoint(value);
    if (!finitePoint(target)) throw new Error("Invalid fixation target");
    const accepted = samples.filter(sample => matches(sample, target) && featureValid(sample));
    const points = accepted.map(sample => ({x: sample.f[0] / 2 + sample.f[1] / 2, y: sample.f[2] / 2 + sample.f[3] / 2}));
    const center = points.length ? {x: median(points.map(point => point.x)), y: median(points.map(point => point.y))} : null;
    const spread = center ? Math.sqrt(points.reduce((sum, point) => sum + (point.x - center.x) ** 2 + (point.y - center.y) ** 2, 0) / points.length) : null;
    const errors = [], predictions = [];
    if (typeof predict === "function") for (const sample of accepted) {
      try {
        const point = predict(sample.f, sample);
        if (finitePoint(point)) {
          predictions.push({x: point.x, y: point.y});
          errors.push(Math.hypot((point.x - target.x) * width, (point.y - target.y) * height));
        }
      } catch { /* A failed prediction remains visibly unavailable. */ }
    }
    const rmsPx = errors.length ? Math.sqrt(errors.reduce((sum, error) => sum + error * error, 0) / errors.length) : null;
    groups.push({id, target: {...target}, points, predictions});
    rows.push({targetIndex: id, count: points.length, predictionCount: errors.length, spread, rmsPx});
  }
  const useErrors = rows.some(row => Number.isFinite(row.rmsPx));
  const missingPredictions = typeof predict === "function" && useErrors ? rows.filter(row => row.predictionCount < row.count || row.count === 0) : [];
  const ranked = rows.filter(row => Number.isFinite(useErrors ? row.rmsPx : row.spread));
  // A failed/missing prediction needs attention before a measurable fit error.
  const incomplete = missingPredictions.reduce((best, row) => {
    const coverage = row.count ? row.predictionCount / row.count : 0;
    const bestCoverage = best?.count ? best.predictionCount / best.count : 0;
    return best === null || coverage < bestCoverage ? row : best;
  }, null);
  const worst = incomplete?.targetIndex ?? ranked.reduce((best, row) => best === null || (useErrors ? row.rmsPx : row.spread) > (useErrors ? best.rmsPx : best.spread) ? row : best, null)?.targetIndex ?? null;
  return {groups, rows, worst};
}

export function replacementSamples(samples, targets, index, newSamples) {
  if (!Array.isArray(samples) || !Array.isArray(targets) || !Number.isInteger(index) || index < 0 || index >= targets.length) throw new Error("Invalid fixation selection");
  const target = targetPoint(targets[index]);
  if (!finitePoint(target) || !samples.some(sample => matches(sample, target))) throw new Error("Selected fixation is missing");
  if (!Array.isArray(newSamples) || newSamples.length !== 12 || !newSamples.every(sample => featureValid(sample) && matches(sample, target))) throw new Error("Repeat requires 12 finite samples from the selected target");
  const dimensions = samples.find(sample => matches(sample, target) && featureValid(sample))?.f.length;
  if (!dimensions || newSamples.some(sample => sample.f.length !== dimensions)) throw new Error("Repeated features do not match the calibration dimensions");
  return [...samples.filter(sample => !matches(sample, target)), ...newSamples.map(sample => ({...sample, f: [...sample.f]}))];
}

export function fixationPlot(report, selected = 0) {
  const groups = (Array.isArray(report?.groups) ? report.groups : []).filter(group => group && typeof group === "object").map(group => ({...group, points: (Array.isArray(group.points) ? group.points : []).filter(finitePoint)}));
  const all = groups.flatMap(group => group.points);
  if (!all.length) return '<text x="300" y="170" text-anchor="middle" fill="currentColor">No captured iris samples</text>';
  const x = value => value * 600, y = value => value * 340;
  const svg = [];
  const centers = new Map(groups.filter(g => finitePoint(g.target)).map(g => [g.id, g.target]));
  // Follow screen-target topology rather than capture order. Each right/down edge
  // is emitted once, with the same scale as the plotted measurement clusters.
  for (const group of groups) {
    const center = centers.get(group.id);
    if (!center || !finitePoint(group.target)) continue;
    for (const axis of ["x", "y"]) {
      const other = axis === "x" ? "y" : "x";
      const next = groups.filter(candidate => finitePoint(candidate.target) && candidate.id !== group.id && Math.abs(candidate.target[other] - group.target[other]) < 1e-9 && candidate.target[axis] > group.target[axis] + 1e-9).sort((a, b) => a.target[axis] - b.target[axis])[0];
      const neighbor = next && centers.get(next.id);
      if (neighbor) svg.push(`<line class="cluster-neighbor" data-from="${group.id}" data-to="${next.id}" x1="${x(center.x)}" y1="${y(center.y)}" x2="${x(neighbor.x)}" y2="${y(neighbor.y)}" stroke="#81939e" stroke-opacity=".4"/>`);
    }
  }

  const ordered = groups.filter(group => group.id !== selected).concat(groups.filter(group => group.id === selected));
  for (const group of ordered) {
    if (!finitePoint(group.target) || !Number.isInteger(group.id) || group.id < 0) continue;
    const color = `hsl(${(group.id * 137.508) % 360} 65% 37%)`;
    const px = x(group.target.x), py = y(group.target.y);
    svg.push(`<g fill="${color}" opacity="${group.id === selected ? .9 : .4}">`);
    for (const point of group.predictions || []) {
      svg.push(`<circle class="gaze-sample" cx="${x(point.x).toFixed(2)}" cy="${y(point.y).toFixed(2)}" r="2.5"/>`);
    }
    svg.push('</g>');
    const lx = px, ly = py;
    svg.push(`<g data-dot="${group.id}" style="cursor:pointer"><title>Dot ${group.id + 1}: ${group.points.length} captured samples</title>`,
      `<circle cx="${lx}" cy="${ly}" r="11" fill="white" fill-opacity=".45" stroke="${color}" stroke-width="${group.id === selected ? 3 : 1}"/>`,
      `<text x="${lx}" y="${ly + 4}" text-anchor="middle" fill="${color}">${group.id + 1}</text></g>`);
  }
  return svg.join('');
}
