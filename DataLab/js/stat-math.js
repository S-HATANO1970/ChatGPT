(() => {
  "use strict";

  const sum = values => values.reduce((total, value) => total + value, 0);
  const mean = values => sum(values) / values.length;
  const dot = (a, b) => a.reduce((total, value, i) => total + value * b[i], 0);
  const squares = values => dot(values, values);
  function centerer(values) {
    const origin = values[0];
    const offset = sum(values.map(value => value - origin)) / values.length;
    return value => (value - origin) - offset;
  }
  const centered = values => values.map(centerer(values));
  const variance = values => values.length > 1 ? squares(centered(values)) / (values.length - 1) : null;
  const sorted = values => [...values].sort((a, b) => a - b);
  const quantile = (ordered, probability) => {
    const position = (ordered.length - 1) * probability;
    const lower = Math.floor(position);
    const fraction = position - lower;
    return ordered[lower] * (1 - fraction) + ordered[Math.ceil(position)] * fraction;
  };
  const transpose = rows => rows[0].map((_, column) => rows.map(row => row[column]));
  const probability = value => Math.min(1, Math.max(0, value));

  // One-sided Jacobi SVD avoids squaring the condition number via XᵀX.
  // Transpose wide designs so that the number of rotations depends on min(n, p).
  function leastSquares(rows, y) {
    const width = rows[0].length;
    const wide = width > rows.length;
    const columns = wide ? rows.map(row => [...row]) : transpose(rows);
    const size = columns.length;
    const vectors = columns.map((_, i) => columns.map((_, j) => Number(i === j)));
    function rotate(a, b, cosine, sine) {
      for (let i = 0; i < a.length; i++) {
        const first = a[i];
        a[i] = cosine * first - sine * b[i];
        b[i] = sine * first + cosine * b[i];
      }
    }
    for (let sweep = 0; sweep < 60; sweep++) {
      let changed = false;
      for (let i = 0; i < size - 1; i++) {
        for (let j = i + 1; j < size; j++) {
          const aa = squares(columns[i]);
          const bb = squares(columns[j]);
          const ab = dot(columns[i], columns[j]);
          if (Math.abs(ab) <= 4 * Number.EPSILON * Math.sqrt(aa) * Math.sqrt(bb)) continue;
          const tau = (bb - aa) / (2 * ab);
          const tangent = Math.sign(tau || 1) / (Math.abs(tau) + Math.hypot(1, tau));
          const cosine = 1 / Math.hypot(1, tangent);
          const sine = tangent * cosine;
          rotate(columns[i], columns[j], cosine, sine);
          rotate(vectors[i], vectors[j], cosine, sine);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const singular = columns.map(column => Math.sqrt(squares(column)));
    const largest = singular.reduce((max, value) => Math.max(max, value), 0);
    if (!Number.isFinite(largest)) throw new Error("データの尺度が大きすぎて回帰を計算できません。");
    const cutoff = largest * Math.max(rows.length, width) * Number.EPSILON;
    const coefficients = Array(width).fill(0);
    const covarianceDiagonal = Array(width).fill(0);
    let smallest = largest;
    let rank = 0;
    for (let i = 0; i < size; i++) {
      const scale = singular[i];
      if (scale <= cutoff) continue;
      rank++;
      smallest = Math.min(smallest, scale);
      const left = wide ? vectors[i] : columns[i];
      const right = wide ? columns[i] : vectors[i];
      const projection = dot(left, y) / scale / (wide ? 1 : scale);
      for (let j = 0; j < width; j++) {
        const unit = wide ? right[j] / scale : right[j];
        coefficients[j] += unit * projection;
        covarianceDiagonal[j] += (unit / scale) ** 2;
      }
    }
    return { coefficients, covarianceDiagonal, rank, condition: rank === size ? largest / smallest : Infinity };
  }

  function logGamma(value) {
    const coefficients = [
      676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406,
      12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7
    ];
    if (value < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * value)) - logGamma(1 - value);
    const z = value - 1;
    const series = coefficients.reduce((total, coefficient, i) => total + coefficient / (z + i + 1), 0.9999999999998099);
    const t = z + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(series);
  }

  const tiny = 1e-300;
  const protect = value => Math.abs(value) < tiny ? tiny : value;

  // Modified Lentz evaluation of the incomplete beta continued fraction (DLMF 8.17.22).
  function betaFraction(x, a, b) {
    let c = 1;
    let d = 1;
    let product = 1;
    for (let i = 1; i <= 1000; i++) {
      const m = Math.floor(i / 2);
      const term = i % 2
        ? -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))
        : m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
      c = protect(1 + term / c);
      d = i === 1 ? 1 : 1 / protect(1 + term * d);
      const factor = c * d;
      product *= factor;
      if (i > 1 && Math.abs(factor - 1) < 1e-14) break;
    }
    return 1 / product;
  }

  function beta(x, a, b) {
    if (x <= 0 || x >= 1) return probability(x);
    if (x > (a + 1) / (a + b + 2)) return 1 - beta(1 - x, b, a);
    const factor = Math.exp(a * Math.log(x) + b * Math.log1p(-x) + logGamma(a + b) - logGamma(a) - logGamma(b));
    return probability(factor * betaFraction(x, a, b) / a);
  }

  function gammaSurvival(x, a) {
    if (x <= 0) return 1;
    if (x === Infinity) return 0;
    const scale = Math.exp(a * Math.log(x) - x - logGamma(a));
    if (x < a + 1) {
      let term = 1 / a;
      let total = term;
      for (let i = 1; i < 10000; i++) {
        term *= x / (a + i);
        total += term;
        if (term <= total * 1e-14) break;
      }
      return probability(1 - scale * total);
    }
    let b = x + 1 - a;
    let c = 1 / tiny;
    let d = 1 / b;
    let product = d;
    for (let i = 1; i < 10000; i++) {
      const term = i * (a - i);
      b += 2;
      c = protect(b + term / c);
      d = 1 / protect(b + term * d);
      const factor = c * d;
      product *= factor;
      if (Math.abs(factor - 1) < 1e-14) break;
    }
    return probability(scale * product);
  }

  const fSurvival = (statistic, df1, df2) => beta(1 / (1 + statistic * (df1 / df2)), df2 / 2, df1 / 2);
  const tTwoSided = (statistic, df) => fSurvival(statistic ** 2, 1, df);
  const chiSquaredSurvival = (statistic, df) => gammaSurvival(statistic / 2, df / 2);

  function inverseSurvival(survival, tail) {
    let low = 0;
    let high = 4;
    let lowValue = 1 - tail;
    let highValue = survival(high) - tail;
    while (highValue > 0) {
      low = high;
      lowValue = highValue;
      high *= 2;
      highValue = survival(high) - tail;
    }
    // Illinois interpolation keeps a bracket while avoiding repeated bisection of smooth tails.
    let lastSide = 0;
    for (let i = 0; i < 48; i++) {
      const point = low - lowValue * (high - low) / (highValue - lowValue);
      const error = survival(point) - tail;
      if (Math.abs(error) <= 1e-10 * Math.min(tail, 1 - tail) || point === low || point === high) return point;
      if (error > 0) {
        low = point;
        lowValue = error;
        if (lastSide === 1) highValue /= 2;
        lastSide = 1;
      } else {
        high = point;
        highValue = error;
        if (lastSide === -1) lowValue /= 2;
        lastSide = -1;
      }
    }
    return (low + high) / 2;
  }

  const sqrtTwoPi = Math.sqrt(2 * Math.PI);
  const normalDensity = x => Math.exp(-x * x / 2) / sqrtTwoPi;

  // West's normal-tail approximation avoids repeated gamma evaluations in quadrature.
  function normalUpper(x) {
    const z = Math.abs(x);
    if (z > 38) return x < 0 ? 1 : 0;
    const densityFactor = Math.exp(-z * z / 2);
    let tail;
    if (z < 7.07106781186547) {
      const numerator = (((((0.0352624965998911 * z + 0.700383064443688) * z
        + 6.37396220353165) * z + 33.912866078383) * z + 112.079291497871) * z
        + 221.213596169931) * z + 220.206867912376;
      const denominator = ((((((0.0883883476483184 * z + 1.75566716318264) * z
        + 16.064177579207) * z + 86.7807322029461) * z + 296.564248779674) * z
        + 637.333633378831) * z + 793.826512519948) * z + 440.413735824752;
      tail = densityFactor * numerator / denominator;
    } else {
      const fraction = z + 1 / (z + 2 / (z + 3 / (z + 4 / (z + 0.65))));
      tail = densityFactor / (fraction * sqrtTwoPi);
    }
    return x < 0 ? 1 - tail : tail;
  }

  // Composite Gauss–Legendre quadrature, using eight interior nodes per interval.
  function quadrature(start, end, step) {
    const nodes = [0.1834346424956498, 0.5255324099163290, 0.7966664774136267, 0.9602898564975363];
    const weights = [0.3626837833783620, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
    const count = Math.ceil((end - start) / step);
    const half = (end - start) / (2 * count);
    return Array.from({ length: count }, (_, i) => {
      const center = start + (2 * i + 1) * half;
      return nodes.flatMap((node, j) => [
        [center - node * half, weights[j] * half], [center + node * half, weights[j] * half]
      ]);
    }).flat();
  }

  const normalNodes = quadrature(-10, 9, 0.75).map(([x, weight]) => [x, normalUpper(x), weight * normalDensity(x)]);
  function studentizedRangeSurvival(groups, df) {
    // Condition on the sample minimum and on the independent chi-square scale.
    // Integrate the survival probability directly to retain precision in the tail.
    const root = Math.sqrt(df);
    const scaleNodes = quadrature(-Math.max(9, 38 / root), 7, 0.75).map(([z, weight]) => {
      const logScale = z / root;
      return [Math.exp(logScale), weight * Math.exp(df * (logScale - Math.expm1(2 * logScale) / 2))];
    });
    const total = sum(scaleNodes.map(([, weight]) => weight));
    return q => {
      if (q <= 0) return 1;
      let integral = 0;
      for (const [scale, scaleWeight] of scaleNodes) {
        if (scaleWeight === 0 || q * scale > 20) continue;
        const width = q * scale;
        let conditional = 0;
        for (const [x, upper, weight] of normalNodes) {
          if (upper === 0) continue;
          const ratio = Math.min(1, normalUpper(x + width) / upper);
          const difference = -Math.expm1((groups - 1) * Math.log1p(-ratio));
          conditional += weight * upper ** (groups - 1) * difference;
        }
        integral += scaleWeight * conditional;
      }
      return probability(groups * integral / total);
    };
  }

  globalThis.DataLabMath = {
    sum, mean, dot, squares, centerer, centered, variance, sorted, quantile, transpose, leastSquares,
    fSurvival, tTwoSided, chiSquaredSurvival, inverseSurvival, studentizedRangeSurvival
  };
})();
