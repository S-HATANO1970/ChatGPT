"""Principal axis factoring with Varimax or Promax on complete quantitative observations."""

import numpy as np

MAX_VARIABLES = 20
PARALLEL_REPETITIONS = 200
PARALLEL_SEED = 42


def max_factors(variables):
    # Nonnegative model degrees of freedom and at least one residual dimension.
    return max((k for k in range(1, variables)
                if (variables - k)**2 >= variables + k), default=0)


def principal_axis(correlation, initial, count):
    communalities = initial.copy()
    reduced = correlation.copy()
    for _ in range(1000):
        np.fill_diagonal(reduced, communalities)
        values, vectors = np.linalg.eigh(reduced)
        if values[-count] <= 1e-10:
            raise ValueError('縮約相関行列に十分な正の固有値がありません。因子数を減らしてください。')
        loadings = vectors[:, -count:][:, ::-1] * np.sqrt(values[-count:][::-1])
        updated = np.sum(loadings**2, axis=1)
        if np.max(np.abs(updated - communalities)) < 1e-7:
            if np.any(updated >= 1):
                raise ValueError('共通性が1以上の項目があります（Heywoodケース）。因子数や変数を見直してください。')
            return loadings
        communalities = updated
    raise ValueError('主因子法が1,000回以内に収束しませんでした。因子数や変数を見直してください。')


def _varimax(loadings):
    norms = np.linalg.norm(loadings, axis=1)
    normalized = loadings / np.where(norms > 0, norms, 1)[:, None]
    count = normalized.shape[1]
    rotation = np.eye(count)
    basis = normalized.copy()
    previous = 0.0
    for _ in range(1000):
        # Each plane rotation maximizes the Varimax criterion for that pair.
        for i in range(count - 1):
            for j in range(i + 1, count):
                a, b = basis[:, i], basis[:, j]
                u, v = a*a - b*b, 2*a*b
                u -= u.mean()
                v -= v.mean()
                angle = .25 * np.arctan2(2 * (u @ v), u @ u - v @ v)
                cosine, sine = np.cos(angle), np.sin(angle)
                turn = np.array([[cosine, -sine], [sine, cosine]])
                basis[:, [i, j]] = basis[:, [i, j]] @ turn
                rotation[:, [i, j]] = rotation[:, [i, j]] @ turn
        objective = np.var(basis**2, axis=0).sum()
        if abs(objective - previous) <= 1e-10:
            break
        previous = objective
    else:
        raise ValueError('Varimax回転が収束しませんでした。')
    return loadings @ rotation, basis


def promax(loadings):
    rotated, basis = _varimax(loadings)
    count = basis.shape[1]
    target = np.sign(basis) * np.abs(basis)**4
    transform = np.linalg.lstsq(basis, target, rcond=None)[0]
    if np.linalg.cond(transform) > 1e6:
        raise ValueError('Promaxの変換が数値的に不安定です。因子数を減らしてください。')
    inverse = np.linalg.solve(transform, np.eye(count))
    scales = np.linalg.norm(inverse, axis=1)
    pattern = (rotated @ transform) * scales
    standardized_inverse = inverse / scales[:, None]
    phi = standardized_inverse @ standardized_inverse.T
    return pattern, phi


def parallel_analysis(n, p):
    """Use full correlation eigenvalues, independently of PAF communalities."""
    rng = np.random.default_rng(PARALLEL_SEED)
    simulated = np.empty((PARALLEL_REPETITIONS, p))
    for run in range(PARALLEL_REPETITIONS):
        sample = rng.standard_normal((n, p))
        simulated[run] = np.linalg.eigvalsh(np.corrcoef(sample, rowvar=False))[::-1]
    return np.percentile(simulated, 95, axis=0)


class FactorAnalyzerService:
    def __init__(self, data, correlation=None):
        self.n, self.p = data.shape
        if not 3 <= self.p <= MAX_VARIABLES:
            raise ValueError('探索的因子分析には量的変数を3〜20個選択してください。')
        if self.n <= self.p:
            raise ValueError('欠損除外後の有効標本数が不足しています。変数数を超える有効行が必要です。')
        constant = data.columns[data.nunique() < 2].tolist()
        if constant:
            raise ValueError('定数変数を外してください。' + '、'.join(constant))
        # Rescale before centering to avoid overflow with large finite inputs.
        values = data.to_numpy(dtype=float, copy=True)
        values /= np.max(np.abs(values), axis=0)
        self.correlation = np.corrcoef(values, rowvar=False) if correlation is None else np.asarray(correlation)
        if not np.isfinite(self.correlation).all():
            raise ValueError('Pearson相関行列を安定して計算できませんでした。')
        self.eigenvalues = np.linalg.eigvalsh(self.correlation)[::-1]
        if self.eigenvalues[-1] <= 1e-8 * self.eigenvalues[0]:
            raise ValueError('相関行列が特異、または数値的に不安定です。重複した変数や相関が極端に高い変数を見直してください。')
        inverse = np.linalg.solve(self.correlation, np.eye(self.p))
        inverse_diagonal = np.diag(inverse)
        self.initial = np.clip(1 - 1 / inverse_diagonal, 0, 1)
        off_diagonal = ~np.eye(self.p, dtype=bool)
        correlations = self.correlation[off_diagonal]
        partial = (inverse / np.sqrt(np.outer(inverse_diagonal, inverse_diagonal)))[off_diagonal]
        signal = correlations @ correlations
        denominator = signal + partial @ partial
        self.kmo = float(signal / denominator) if denominator > 1e-15 else None
        self.diagnostics = []
        if self.kmo is not None and self.kmo < .60:
            self.diagnostics.append('low_kmo')
        if np.max(np.abs(correlations)) < .30:
            self.diagnostics.append('weak_correlations')
        if np.max(np.abs(correlations)) >= .95:
            self.diagnostics.append('high_correlation')
        if self.n < max(50, 5*self.p):
            self.diagnostics.append('small_sample')

    def fit(self, count, rotation='promax'):
        initial = principal_axis(self.correlation, self.initial, count)
        if rotation not in ('varimax', 'promax'):
            raise ValueError('回転法はVarimaxまたはPromaxを選択してください。')
        if count == 1:
            pattern, phi = initial, np.eye(1)
        elif rotation == 'varimax':
            pattern, phi = _varimax(initial)[0], np.eye(count)
        else:
            pattern, phi = promax(initial)
        reproduced = pattern @ phi @ pattern.T
        communalities = np.diag(reproduced)
        if (not np.isfinite(reproduced).all() or
                not np.allclose(reproduced, initial @ initial.T, atol=1e-7, rtol=1e-6) or
                np.any((communalities < 0) | (communalities >= 1))):
            raise ValueError('回転後の共通性を安定して推定できませんでした。因子数や変数を見直してください。')
        # Orient by the largest absolute loading, then order by pattern magnitude.
        order = np.argsort(-np.sum(pattern**2, axis=0), kind='stable')
        pattern = pattern[:, order]
        phi = phi[np.ix_(order, order)]
        signs = np.where(pattern[np.argmax(np.abs(pattern), axis=0), np.arange(count)] < 0, -1, 1)
        return pattern * signs, phi * np.outer(signs, signs), communalities

