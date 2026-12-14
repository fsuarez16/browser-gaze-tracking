(function (root) {
  const CONFIG = Object.freeze({
    version: 2,
    lowPercentile: 0.02,
    highPercentile: 0.98,
    claheClipLimit: 2,
    eyeTileGrid: [4, 2],
    faceTileGrid: [2, 3],
    gaussianKernel: 3,
    gaussianSigmaApprox: 0.8,
    minRawMean: 5,
    maxRawMean: 250,
    minRawStd: 2.5
  });

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

  function percentile(values, fraction) {
    if (!values.length) return 0;
    const sorted = Array.from(values).sort((a, b) => a - b);
    const position = clamp(fraction, 0, 1) * (sorted.length - 1);
    const lower = Math.floor(position), upper = Math.ceil(position), weight = position - lower;
    return sorted[lower] * (1 - weight) + sorted[upper] * weight;
  }

  function statistics(values) {
    const mean = values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
    const std = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length || 1));
    return { mean, std };
  }

  function winsorize(values, lowFraction = CONFIG.lowPercentile, highFraction = CONFIG.highPercentile) {
    const low = percentile(values, lowFraction), high = percentile(values, highFraction);
    if (!Number.isFinite(low) || !Number.isFinite(high) || high - low < 1) return Array.from(values);
    return Array.from(values, value => clamp(value, low, high));
  }

  function gaussianBlur3x3(values, width, height) {
    const output = new Array(values.length), kernel = [1, 2, 1];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      let sum = 0, weightSum = 0;
      for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) {
        const sx = clamp(x + kx, 0, width - 1), sy = clamp(y + ky, 0, height - 1);
        const weight = kernel[kx + 1] * kernel[ky + 1];
        sum += values[sy * width + sx] * weight; weightSum += weight;
      }
      output[y * width + x] = sum / weightSum;
    }
    return output;
  }

  function clahe(values, width, height, grid = CONFIG.eyeTileGrid, clipLimit = CONFIG.claheClipLimit) {
    const gridX = clamp(Math.round(grid[0]), 1, width), gridY = clamp(Math.round(grid[1]), 1, height), luts = [];
    for (let ty = 0; ty < gridY; ty++) for (let tx = 0; tx < gridX; tx++) {
      const x0 = Math.floor(tx * width / gridX), x1 = Math.floor((tx + 1) * width / gridX);
      const y0 = Math.floor(ty * height / gridY), y1 = Math.floor((ty + 1) * height / gridY);
      const histogram = new Array(256).fill(0), area = Math.max(1, (x1 - x0) * (y1 - y0));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) histogram[clamp(Math.round(values[y * width + x]), 0, 255)]++;
      const cap = Math.max(2, Math.ceil(clipLimit * area / 64));
      let excess = 0;
      for (let i = 0; i < 256; i++) if (histogram[i] > cap) { excess += histogram[i] - cap; histogram[i] = cap; }
      const whole = Math.floor(excess / 256), remainder = excess % 256;
      for (let i = 0; i < 256; i++) histogram[i] += whole + (i < remainder ? 1 : 0);
      const lut = new Array(256); let cumulative = 0, total = histogram.reduce((sum, value) => sum + value, 0) || 1;
      for (let i = 0; i < 256; i++) { cumulative += histogram[i]; lut[i] = 255 * cumulative / total; }
      luts.push(lut);
    }
    const output = new Array(values.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const gx = clamp((x + 0.5) * gridX / width - 0.5, 0, gridX - 1), gy = clamp((y + 0.5) * gridY / height - 0.5, 0, gridY - 1);
      const tx0 = Math.floor(gx), tx1 = clamp(tx0 + 1, 0, gridX - 1);
      const ty0 = Math.floor(gy), ty1 = clamp(ty0 + 1, 0, gridY - 1);
      const wx = gx - tx0, wy = gy - ty0, bin = clamp(Math.round(values[y * width + x]), 0, 255);
      const top = luts[ty0 * gridX + tx0][bin] * (1 - wx) + luts[ty0 * gridX + tx1][bin] * wx;
      const bottom = luts[ty1 * gridX + tx0][bin] * (1 - wx) + luts[ty1 * gridX + tx1][bin] * wx;
      output[y * width + x] = top * (1 - wy) + bottom * wy;
    }
    return output;
  }

  function standardize(values) {
    const { mean, std } = statistics(values);
    if (!Number.isFinite(std) || std < 1e-6) return values.map(() => 0);
    return values.map(value => clamp((value - mean) / std, -4, 4));
  }

  function preprocessGrayscale(values, width, height, kind = "eye") {
    if (!values || values.length !== width * height || !Array.from(values).every(Number.isFinite)) throw new Error("Invalid grayscale patch");
    const raw = statistics(values), valid = raw.mean >= CONFIG.minRawMean && raw.mean <= CONFIG.maxRawMean && raw.std >= CONFIG.minRawStd;
    const clipped = winsorize(values), equalized = clahe(clipped, width, height, kind === "face" ? CONFIG.faceTileGrid : CONFIG.eyeTileGrid);
    const blurred = gaussianBlur3x3(equalized, width, height), normalized = standardize(blurred);
    return { values: normalized, valid, raw };
  }

  function selectComponentCount(eigenvalues, totalVariance, target = 0.97, minimum = 6) {
    if (!eigenvalues.length || !(totalVariance > 0)) return { count: 0, explainedVariance: 0, capped: true };
    let cumulative = 0, count = eigenvalues.length;
    for (let i = 0; i < eigenvalues.length; i++) {
      cumulative += Math.max(0, eigenvalues[i]);
      if (i + 1 >= Math.min(minimum, eigenvalues.length) && cumulative / totalVariance >= target) { count = i + 1; break; }
    }
    const explainedVariance = eigenvalues.slice(0, count).reduce((sum, value) => sum + Math.max(0, value), 0) / totalVariance;
    return { count, explainedVariance: Math.min(1, explainedVariance), capped: explainedVariance + 1e-9 < target };
  }

  root.LightingMath = { CONFIG, percentile, statistics, winsorize, gaussianBlur3x3, clahe, standardize, preprocessGrayscale, selectComponentCount };
})(globalThis);
