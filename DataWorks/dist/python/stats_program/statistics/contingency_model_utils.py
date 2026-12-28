"""Shared Poisson likelihood diagnostics for complete contingency tables."""
import numpy as np
import pandas as pd
from scipy.special import gammaln, xlogy
from scipy.stats import chi2, norm
from statsmodels.stats.multitest import multipletests


def counts(analyzer, widths):
    # A = first x, B = y, C = second x. Keep empty combinations.
    names = analyzer.Xnames or []
    if len(names) + 1 not in widths or analyzer.Yname is None:
        raise ValueError("Specify y and the required number of x variables.")
    frame = pd.concat([analyzer.X.iloc[:, 0], analyzer.y, analyzer.X.iloc[:, 1:]], axis=1)
    if frame.columns.has_duplicates:
        raise ValueError("Variables must be distinct.")
    factors = [pd.factorize(frame[c], sort=True) for c in frame]
    levels = [pd.Index(level, name=c) for c, (_, level) in zip(frame, factors)]
    shape = tuple(map(len, levels))
    if min(shape) < 2:
        raise ValueError("Each variable needs at least two observed categories.")
    if max(shape) > 50:
        raise ValueError("At most 50 categories per variable are supported.")
    observed = np.zeros(shape)
    np.add.at(observed, tuple(code for code, _ in factors), 1)
    return observed, levels


def table(values, levels):
    if len(levels) == 2:
        return pd.DataFrame(values, index=levels[0], columns=levels[1])
    index = pd.MultiIndex.from_product([levels[2], levels[0]])
    return pd.DataFrame(values.transpose(2, 0, 1).reshape(-1, len(levels[1])),
                        index=index, columns=levels[1])


def diagnostics(n, mu, levels, parameters, *, regular=True):
    df = n.size - parameters
    loglik = (xlogy(n, mu) - mu - gammaln(n + 1)).sum()
    ratio = np.divide(n, mu, out=np.ones_like(n), where=mu > 0)
    terms = np.maximum(0, 2 * (xlogy(n, ratio) - n + mu))
    pearson = np.divide(n - mu, np.sqrt(mu), out=np.zeros_like(n), where=mu > 0)
    g2 = terms.sum()
    stats = dict(G2=g2, df=df, p_value=chi2.sf(g2, df) if df and regular else np.nan,
                 pearson_chi2=np.sum(pearson**2), log_likelihood=loglik,
                 parameters=parameters, AIC=2*(parameters-loglik),
                 BIC=parameters*np.log(n.sum())-2*loglik)
    warnings = []
    if (mu < 5).any():
        warnings.append("Expected counts below 5; asymptotic inference may be unreliable.")
    if not regular:
        warnings.append("Boundary or unidentified fit; nominal parameter counts, AIC and BIC require caution.")
    result = dict(goodness_of_fit=stats, expected_counts=table(mu, levels),
                  residuals=table(n-mu, levels), pearson_residuals=table(pearson, levels),
                  deviance_residuals=table(np.sign(n-mu)*np.sqrt(terms), levels),
                  warnings=warnings, converged=True)
    if n.ndim == 2:
        with np.errstate(divide='ignore', invalid='ignore'):
            for label, a in [('observed', n), ('fitted', mu)]:
                odds = a[:-1, :-1]*a[1:, 1:] / (a[:-1, 1:]*a[1:, :-1])
                result[label + '_local_odds_ratios'] = table(odds, [x[:-1] for x in levels])
    return result


def adjusted(result, levels, leverage, adjustment):
    if np.any(leverage >= 1 - 1e-12):
        result['warnings'].append("Unit leverage; adjusted residuals unavailable.")
        return
    z = result['pearson_residuals'].to_numpy() / np.sqrt(1-leverage)
    p = 2*norm.sf(abs(z))
    if adjustment == 'holm':
        p = multipletests(p.ravel(), method='holm')[1].reshape(p.shape)
    result.update(adj_residuals=table(z, levels), residual_p_value=table(p, levels),
                  residual_adjustment=adjustment)


def failed_fit(message):
    fields = ('G2', 'df', 'p_value', 'pearson_chi2', 'log_likelihood', 'parameters', 'AIC', 'BIC')
    # No accepted solution. Zero would incorrectly imply convergence at the initial point.
    return dict(converged=False, iterations=None,
                goodness_of_fit=dict.fromkeys(fields, np.nan), warnings=[message])


def table_diagnostics(n):
    expected = np.full(n.shape, n.sum(), dtype=float)
    margins = []
    for axis in range(n.ndim):
        margin = n.sum(axis=tuple(i for i in range(n.ndim) if i != axis), keepdims=True)
        expected *= margin/n.sum()
        margins.append(int(margin.min()))
    return {'サンプル数':int(n.sum()), '分割表（A × B × C）' if n.ndim == 3 else '分割表（A × B）':' × '.join(map(str,n.shape)),
            '全セル数':n.size, '度数0のセル数':int((n == 0).sum()),
            '度数0の割合（%）':100*(n == 0).mean(),
            '期待度数5未満のセル数':int((expected < 5).sum()),
            '期待度数5未満の割合（%）':100*(expected < 5).mean(),
            '最小周辺度数':min(margins)}


def summarize(fits):
    return pd.DataFrame.from_dict({key: dict(fit['goodness_of_fit'], converged=fit['converged'])
                                   for key, fit in fits.items()}, orient='index')
