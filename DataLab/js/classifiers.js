(() => {
  "use strict";

  const { sum, dot, squares } = DataLabMath;

  // MT19937 with rejection sampling for the legacy NumPy shuffle sequence.
  function randomGenerator(seed) {
    const state = new Uint32Array(624);
    state[0] = seed;
    for (let i = 1; i < state.length; i++) {
      state[i] = Math.imul(1812433253, state[i - 1] ^ (state[i - 1] >>> 30)) + i;
    }
    let position = state.length;
    function next() {
      if (position === state.length) {
        for (let i = 0; i < state.length; i++) {
          const bits = (state[i] & 0x80000000) | (state[(i + 1) % 624] & 0x7fffffff);
          state[i] = state[(i + 397) % 624] ^ (bits >>> 1) ^ ((bits & 1) ? 0x9908b0df : 0);
        }
        position = 0;
      }
      let bits = state[position++];
      bits ^= bits >>> 11;
      bits ^= (bits << 7) & 0x9d2c5680;
      bits ^= (bits << 15) & 0xefc60000;
      return (bits ^ (bits >>> 18)) >>> 0;
    }
    function index(maximum) {
      let mask = maximum;
      for (let shift = 1; shift < 32; shift *= 2) mask |= mask >>> shift;
      let result;
      do { result = (next() & mask) >>> 0; } while (result > maximum);
      return result;
    }
    function shuffle(values) {
      const copy = [...values];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = index(i);
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    }
    return { index, shuffle };
  }

  function logistic(rows, labels, classes) {
    const width = rows[0].length + 1;
    const data = rows.map(row => [1, ...row]);
    const classCount = classes.length === 2 ? 1 : classes.length;
    const step = 1 / ((classCount === 1 ? 0.25 : 0.5) * sum(data.map(squares)) + 1);
    let weights = Array(classCount * width).fill(0);
    let point = weights;
    let momentum = 1;
    for (let iteration = 0; iteration < 2000; iteration++) {
      const gradient = point.map((value, index) => index % width ? value : 0);
      const blocks = Array.from({ length: classCount }, (_, i) => point.slice(i * width, (i + 1) * width));
      for (let i = 0; i < data.length; i++) {
        const row = data[i];
        const scores = blocks.map(block => dot(row, block));
        let errors;
        if (classCount === 1) {
          errors = [1 / (1 + Math.exp(-scores[0])) - Number(labels[i] === 1)];
        } else {
          const peak = scores.reduce((maximum, score) => Math.max(maximum, score), -Infinity);
          const expScores = scores.map(score => Math.exp(score - peak));
          const total = sum(expScores);
          errors = expScores.map((score, label) => score / total - Number(label === labels[i]));
        }
        for (let label = 0; label < classCount; label++) {
          for (let j = 0; j < width; j++) gradient[label * width + j] += errors[label] * row[j];
        }
      }
      if (gradient.every(value => Math.abs(value) < 1e-5)) {
        weights = point;
        break;
      }
      const next = point.map((value, i) => value - step * gradient[i]);
      const nextMomentum = (1 + Math.hypot(1, 2 * momentum)) / 2;
      point = next.map((value, i) => value + (momentum - 1) / nextMomentum * (value - weights[i]));
      weights = next;
      momentum = nextMomentum;
    }
    const blocks = Array.from({ length: classCount }, (_, i) => weights.slice(i * width, (i + 1) * width));
    return row => {
      const scores = blocks.map(block => dot([1, ...row], block));
      return classCount === 1 ? Number(scores[0] > 0) : argmax(scores);
    };
  }

  function argmax(values) {
    return values.reduce((best, value, i) => value > values[best] ? i : best, 0);
  }

  function decisionTree(rows, labels, classCount, random, bootstrap) {
    const width = rows[0].length;
    const candidates = Array.from({ length: width }, (_, i) => i);
    const maxFeatures = bootstrap ? Math.max(1, Math.floor(Math.sqrt(width))) : width;
    const root = {};
    const tasks = [[root, rows.map((_, i) => bootstrap ? random.index(rows.length - 1) : i)]];
    while (tasks.length) {
      const [node, indices] = tasks.pop();
      const counts = Array(classCount).fill(0);
      for (const i of indices) counts[labels[i]]++;
      node.label = argmax(counts);
      if (counts[node.label] === indices.length) continue;
      let best = null;
      let bestScore = squares(counts) / indices.length;
      const features = random.shuffle(candidates);
      for (let f = 0; f < features.length && (f < maxFeatures || !best); f++) {
        const feature = features[f];
        const ordered = [...indices].sort((i, j) => rows[i][feature] - rows[j][feature]);
        const left = Array(classCount).fill(0);
        const right = [...counts];
        let leftSquares = 0;
        let rightSquares = squares(right);
        for (let i = 1; i < ordered.length; i++) {
          const label = labels[ordered[i - 1]];
          leftSquares += 2 * left[label]++ + 1;
          rightSquares += 1 - 2 * right[label]--;
          const value = rows[ordered[i - 1]][feature];
          const next = rows[ordered[i]][feature];
          if (value === next) continue;
          const score = leftSquares / i + rightSquares / (ordered.length - i);
          if (score > bestScore + 1e-12 || (!best && score >= bestScore - 1e-12)) {
            bestScore = score;
            const midpoint = value / 2 + next / 2;
            best = { feature, threshold: midpoint < next ? midpoint : value, left: {}, right: {} };
          }
        }
      }
      if (!best) continue;
      Object.assign(node, best);
      const low = [];
      const high = [];
      for (const i of indices) (rows[i][node.feature] <= node.threshold ? low : high).push(i);
      tasks.push([node.left, low], [node.right, high]);
    }
    return row => {
      let node = root;
      while (node.left) node = row[node.feature] <= node.threshold ? node.left : node.right;
      return node.label;
    };
  }

  // Dual pair updates with box constraint C=1 for both C-SVC and epsilon-SVR.
  function solveDual(indices, signs, residual, kernel) {
    const n = indices.length;
    const alpha = new Float64Array(n);
    // A pair update preserves the zero sum of signed coefficients.
    const epsilon = 1e-10;
    const canIncrease = i => signs[i] === 1 ? alpha[i] < 1 - epsilon : alpha[i] > epsilon;
    const canDecrease = i => signs[i] === -1 ? alpha[i] < 1 - epsilon : alpha[i] > epsilon;
    const limit = Math.max(10000, Math.min(200000, n * 100));
    for (let iteration = 0; iteration < limit; iteration++) {
      let first = -1;
      for (let i = 0; i < n; i++) {
        if (canIncrease(i) && (first < 0 || residual[i] > residual[first])) first = i;
      }
      if (first < 0) break;
      const firstKernel = kernel(indices[first]);
      const firstRoom = signs[first] === 1 ? 1 - alpha[first] : alpha[first];
      let second = -1;
      let bestGain = 0;
      let step = 0;
      for (let j = 0; j < n; j++) {
        if (!canDecrease(j)) continue;
        const gap = residual[first] - residual[j];
        if (gap <= 0.001) continue;
        const curvature = 2 * (1 - firstKernel[indices[j]]);
        const secondRoom = signs[j] === 1 ? alpha[j] : 1 - alpha[j];
        const movement = Math.min(firstRoom, secondRoom, gap / Math.max(curvature, epsilon));
        const gain = movement * (gap - 0.5 * movement * curvature);
        if (gain > bestGain) {
          second = j;
          bestGain = gain;
          step = movement;
        }
      }
      if (second < 0) break;
      const secondKernel = kernel(indices[second]);
      alpha[first] += signs[first] * step;
      alpha[second] -= signs[second] * step;
      for (let i = 0; i < n; i++) residual[i] -= step * (firstKernel[indices[i]] - secondKernel[indices[i]]);
    }
    let lower = -Infinity;
    let upper = Infinity;
    const free = [];
    const supports = [];
    for (let i = 0; i < n; i++) {
      if (canIncrease(i)) lower = Math.max(lower, residual[i]);
      if (canDecrease(i)) upper = Math.min(upper, residual[i]);
      if (alpha[i] > epsilon && alpha[i] < 1 - epsilon) free.push(residual[i]);
      if (alpha[i] > epsilon) supports.push([indices[i], alpha[i] * signs[i]]);
    }
    const intercept = free.length ? sum(free) / free.length : (lower + upper) / 2;
    return similarities => intercept + supports.reduce((score, [i, weight]) => score + weight * similarities[i], 0);
  }

  function rbfKernel(rows) {
    const width = rows[0].length;
    const average = sum(rows.map(sum)) / (rows.length * width);
    const variance = sum(rows.map(row => sum(row.map(value => (value - average) ** 2)))) / (rows.length * width);
    const gamma = variance ? 1 / (width * variance) : 1;
    function similarities(row) {
      return Float64Array.from(rows, other => {
        let distance = 0;
        for (let i = 0; i < width; i++) distance += (row[i] - other[i]) ** 2;
        return Math.exp(-gamma * distance);
      });
    }
    const cache = new Map();
    const maxCached = Math.max(2, Math.min(rows.length, Math.floor(8_000_000 / rows.length)));
    function kernel(index) {
      const existing = cache.get(index);
      if (existing) {
        cache.delete(index);
        cache.set(index, existing);
        return existing;
      }
      if (cache.size === maxCached) cache.delete(cache.keys().next().value);
      const values = similarities(rows[index]);
      cache.set(index, values);
      return values;
    }
    return { kernel, similarities };
  }

  function fitSvr(rows, targets) {
    const center = sum(targets) / targets.length;
    const scale = Math.sqrt(sum(targets.map(y => (y-center) ** 2)) / targets.length);
    if (!scale) return () => center;
    const { kernel, similarities } = rbfKernel(rows);
    // Each observation has a lower and upper boundary of the epsilon tube.
    const indices = targets.flatMap((_, i) => [i, i]);
    const signs = indices.map((_, i) => i % 2 ? -1 : 1);
    const residual = Float64Array.from(indices, (index, i) =>
      (targets[index] - center) / scale - signs[i] * 0.1);
    const predict = solveDual(indices, signs, residual, kernel);
    return row => center + scale * predict(similarities(row));
  }

  function svm(rows, labels, classes) {
    const { kernel, similarities } = rbfKernel(rows);
    const members = classes.map(() => []);
    labels.forEach((label, i) => members[label].push(i));
    const pairs = [];
    for (let i = 0; i < classes.length - 1; i++) {
      for (let j = i + 1; j < classes.length; j++) {
        const indices = [...members[i], ...members[j]];
        const signs = indices.map(index => labels[index] === i ? 1 : -1);
        pairs.push([i, j, solveDual(indices, signs, Float64Array.from(signs), kernel)]);
      }
    }
    return row => {
      const values = similarities(row);
      const votes = classes.map(() => 0);
      for (const [i, j, predict] of pairs) votes[predict(values) > 0 ? i : j]++;
      return argmax(votes);
    };
  }

  function fitClassifier(kind, rows, targets, seed) {
    const classes = [...new Set(targets)].sort();
    const indices = new Map(classes.map((label, i) => [label, i]));
    const labels = targets.map(label => indices.get(label));
    const random = randomGenerator(seed);
    let predict;
    switch (kind) {
      case "logistic": predict = logistic(rows, labels, classes); break;
      case "tree": predict = decisionTree(rows, labels, classes.length, random, false); break;
      case "forest": {
        const forest = Array.from({ length: 100 }, () => decisionTree(rows, labels, classes.length, random, true));
        predict = row => {
          const votes = classes.map(() => 0);
          for (const tree of forest) votes[tree(row)]++;
          return argmax(votes);
        };
        break;
      }
      case "svm": predict = svm(rows, labels, classes); break;
      default: throw new Error("分類モデルの種類が不正です。");
    }
    return row => classes[predict(row)];
  }

  globalThis.DataLabModels = { randomGenerator, fitClassifier, fitSvr };
})();
