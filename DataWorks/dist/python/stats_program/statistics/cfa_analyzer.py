"""Simple-structure CFA by continuous ML or latent-response correlation ULS."""
import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.stats import chi2
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.analysis_output import AnalysisOutput


def _correlation_covariance(x, ordinal, s, pairs, *, return_influence=False):
    """Casewise influence of two-step estimates, including estimated margins."""
    from scipy.special import ndtri, ndtr
    from stats_program.scale_matrix_analyzer import _log_cells

    def density(z):
        return np.exp(-.5*z*z)/np.sqrt(2*np.pi)

    n = len(x)
    cuts, codes, z = {}, {}, {}
    for i, name in enumerate(x):
        v = x[name].to_numpy(float)
        if name in ordinal:
            _, codes[i], counts = np.unique(v, return_inverse=True, return_counts=True)
            cuts[i] = ndtri(np.r_[0, counts.cumsum()/n])
        else:
            z[i] = (v-v.mean())/v.std()

    def margin(i, gradient):
        # Influence of each empirical cumulative proportion transformed by probit.
        thresholds = cuts[i][1:-1]
        weights = gradient/density(thresholds)
        return np.r_[weights[::-1].cumsum()[::-1], 0][codes[i]] - weights @ ndtr(thresholds)

    def polychoric(i, j, r):
        a, b = cuts[i], cuts[j]
        logp = _log_cells(np.array([r]), a, b)[0]
        prob = np.exp(logp)
        counts = np.bincount(codes[i]*prob.shape[1]+codes[j], minlength=prob.size)
        weights = counts.reshape(prob.shape)/n/prob

        def gradient(u, v, w):
            t = u[1:-1, None]
            conditional = np.diff(ndtr((v-r*t)/np.sqrt(1-r*r)), axis=1)
            return (density(t)*conditional*(w[:-1]-w[1:])).sum(axis=1)

        adj = margin(i, gradient(a,b,weights)) + margin(j, gradient(b,a,weights.T))
        return logp[codes[i], codes[j]], adj

    def polyserial(i, j, r):
        v, c = z[j], codes[i]
        scale = np.sqrt(1-r*r)
        lo = (cuts[i][c]-r*v)/scale
        hi = (cuts[i][c+1]-r*v)/scale
        prob = np.maximum(np.where(lo>0, ndtr(-lo)-ndtr(-hi), ndtr(hi)-ndtr(lo)), 1e-100)
        lower, upper = density(lo)/(scale*prob), density(hi)/(scale*prob)
        grad = (np.bincount(c, upper)[:-1]-np.bincount(c, lower)[1:])/n
        # Mean and log standard deviation of the continuous margin.
        dv = r*(lower-upper)
        adj = margin(i, grad) - dv.mean()*v - (dv*v).mean()*(v*v-1)/2
        return np.log(prob), adj

    influence = np.empty((len(pairs[0]), n))
    for index, (i, j) in enumerate(zip(*pairs)):
        r = s[i,j]
        if i in z and j in z:
            influence[index] = z[i]*z[j] - r*(z[i]**2+z[j]**2)/2
            continue
        if i in z:
            i,j = j,i
        evaluate = polychoric if j in cuts else polyserial
        if abs(r) >= .99899:
            return None
        h = min(1e-4, (1-abs(r))*.01)
        plus, upper = evaluate(i,j,r+h)
        minus, lower = evaluate(i,j,r-h)
        center, _ = evaluate(i,j,r)
        information = (2*center-plus-minus).mean()/h**2
        if not np.isfinite(information) or information <= 1e-10:
            return None
        influence[index] = (plus-minus + upper-lower)/(2*h*information)
    influence -= influence.mean(axis=1, keepdims=True)
    if return_influence:
        return influence
    return influence @ influence.T/n


def _adjusted_statistic(raw, covariance):
    """Match the first two moments of the ULS quadratic form to chi-square."""
    df = len(covariance)
    trace2 = np.sum(covariance**2)
    if not df or not np.isfinite(trace2) or trace2 <= 1e-16:
        return None
    return max(0., df + np.sqrt(df/trace2)*(raw-np.trace(covariance)))


def _uls_tests(x, ordinal, s, pairs, model, params, loss):
    gamma = _correlation_covariance(x, ordinal, s, pairs)
    if gamma is None or not np.isfinite(gamma).all():
        return None, None
    # Project onto the orthogonal complement of the fitted correlation derivatives.
    steps = np.diag(1e-5*np.maximum(1., np.abs(params)))
    jac = np.column_stack([(model(params+d)[0]-model(params-d)[0])[pairs]/(2*d.max())
                           for d in steps])
    if np.linalg.matrix_rank(jac) < len(params):
        return None, None
    basis = np.linalg.qr(jac, mode='complete')[0][:, len(params):]
    return (_adjusted_statistic(len(x)*loss, basis.T @ gamma @ basis),
            _adjusted_statistic(len(x)*np.sum(s[pairs]**2), gamma))


class CFAAnalyzer(BaseAnalyzer):
    def analyze(self, *, assignments, correlated=True, ordinal=()):
        """One factor label per column, in dataset order."""
        self.results = {}
        x = self.X.replace([np.inf, -np.inf], np.nan).dropna()
        n, p = x.shape
        if not 3 <= p <= 20 or x.select_dtypes(include='number', exclude='complex').shape != x.shape:
            raise ValueError('量的変数・順序尺度を3〜20個選択してください。')
        if (not isinstance(assignments, (list, tuple)) or len(assignments) != p
                or not all(isinstance(a, str) and a.strip() for a in assignments)
                or not isinstance(correlated, bool)):
            raise ValueError('各変数の因子と因子間相関の設定を確認してください。')
        groups, labels = pd.factorize(np.array(assignments))
        k = len(labels)
        if min(np.bincount(groups)) < 3:
            raise ValueError('各因子に3項目以上を割り当ててください。')
        if n <= p or (x.std() == 0).any():
            raise ValueError('変数数を超える完全ケースと、各変数のばらつきが必要です。')
        if isinstance(ordinal, str) or not set(ordinal).issubset(x.columns):
            raise ValueError('順序尺度には分析対象の列名を指定してください。')
        ordinal = set(ordinal)
        if ordinal:
            from stats_program.scale_matrix_analyzer import ScaleMatrixAnalyzer
            from stats_program.statistical_dataset import StatisticalDataset
            dataset = StatisticalDataset(x, x=list(x.columns))
            method = 'polychoric' if len(ordinal) == p else 'mixed'
            s = ScaleMatrixAnalyzer(dataset).analyze(method=method, ordinal=ordinal).results['matrix'].to_numpy()
        else:
            s = x.corr().to_numpy()
        if not np.isfinite(s).all() or np.linalg.eigvalsh(s).min() < 1e-9:
            raise ValueError('相関行列が特異です。重複や線形従属を確認してください。')
        logdet = np.linalg.slogdet(s)[1] if not ordinal else None
        pairs = np.tril_indices(p, -1)
        lower = np.tril_indices(k, -1)
        q = len(lower[0]) if correlated else 0
        design = np.eye(k)[groups]

        def model(t):
            # Normalizing a triangular square root keeps Phi positive definite.
            root = np.eye(k)
            if q:
                root[lower] = t[-q:]
                root /= np.linalg.norm(root, axis=1, keepdims=True)
            phi = root @ root.T
            loading = design * t[:p, None]
            errors = 1-t[:p]**2 if ordinal else t[p:2*p]
            return loading @ phi @ loading.T + np.diag(errors), phi

        def objective(t):
            sigma, _ = model(t)
            if ordinal:
                return np.sum((s-sigma)[pairs]**2)
            return np.linalg.slogdet(sigma)[1] + np.trace(np.linalg.solve(sigma, s)) - logdet - p

        start = np.zeros(p)
        for g in range(k):
            idx = np.flatnonzero(groups == g)
            vec = np.linalg.eigh(s[np.ix_(idx, idx)])[1][:, -1]
            start[idx] = np.where(vec * vec[0] < 0, -.65, .65)
        if ordinal:
            bounds = [(-.999999, .999999)]*p
        else:
            start = np.r_[start, np.full(p, .58)]
            bounds = [(None, None)]*p + [(1e-6, None)]*p
        fit = minimize(objective, np.r_[start, np.zeros(q)], method='L-BFGS-B',
                       bounds=bounds + [(None, None)]*q, options={'ftol': 1e-13, 'maxiter': 1000})
        if not fit.success or not np.isfinite(fit.fun):
            raise ValueError('確認的因子分析が収束しませんでした。因子構成を確認してください。')
        sigma, phi = model(fit.x)
        boundary = np.max(abs(fit.x[:p])) >= .999998 if ordinal else fit.x[p:2*p].min() <= 1.1e-6
        if boundary or np.linalg.eigvalsh(phi).min() < 1e-5:
            raise ValueError('誤差分散がほぼ0、または因子が線形従属です。因子構成を見直してください。')
        sd = np.sqrt(sigma.diagonal())
        loading = fit.x[:p] / sd
        signs = np.where(loading[np.unique(groups, return_index=True)[1]] < 0, -1, 1)
        phi *= np.outer(signs, signs)
        residual = s - sigma / np.outer(sd, sd)
        df0 = p*(p-1)//2
        df = df0 - p - q
        metrics = {'有効標本数': n, '自由度': df}
        if ordinal:
            stat, null = _uls_tests(x, ordinal, s, pairs, model, fit.x, fit.fun) if df else (None, None)
        else:
            stat, null = max(0., fit.fun)*(n-1), -(n-1)*logdet
        if stat is None:
            metrics.update(dict.fromkeys(['χ²', 'p値', 'CFI', 'TLI', 'RMSEA']))
        else:
            excess = max(0., stat-df)
            baseline = null-df0 if null is not None else 0.
            metrics.update({'χ²': stat, 'p値': chi2.sf(stat, df) if df else None,
                            'CFI': 1-excess/max(excess, baseline) if df and baseline > 0 else None,
                            'TLI': 1-(stat-df)*df0/(df*baseline) if df and baseline > 0 else None,
                            'RMSEA': np.sqrt(excess/(df*(n-1))) if df else None})
        metrics['SRMR'] = np.sqrt(np.mean((s-sigma)[np.tril_indices(p)]**2))
        self.results = {
            'モデル適合度': pd.DataFrame([metrics]),
            '標準化推定値': pd.DataFrame({'変数': x.columns, '因子': assignments,
                                      '因子負荷量': loading*signs[groups], 'R²': loading**2,
                                      '誤差分散': 1-loading**2}),
            '因子間相関': pd.DataFrame(phi, index=labels, columns=labels),
            '残差相関（観測－モデル）': pd.DataFrame(residual, index=x.columns, columns=x.columns)}
        return AnalysisOutput(self.results)
