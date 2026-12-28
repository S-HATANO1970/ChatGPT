"""Numerical extensions; no UI, plotting or additional package dependencies."""
from itertools import combinations
import numpy as np
import pandas as pd
from scipy import stats


def correlation_statistics(data, names, method):
    functions = {'pearson': stats.pearsonr, 'spearman': stats.spearmanr,
                 'kendall': lambda x, y: stats.kendalltau(x, y, variant='b')}
    if method not in functions:
        raise ValueError('相関係数はPearson・Spearman・Kendallから選択してください。')
    coefficients = pd.DataFrame(np.eye(len(names)), index=names, columns=names)
    pvalues = pd.DataFrame(np.nan, index=names, columns=names)
    sizes = pd.DataFrame(0, index=names, columns=names)
    notes = []
    for name in names:
        sizes.loc[name, name] = data[name].notna().sum()
        if data[name].nunique() < 2:
            notes.append(('constant_variable', name))
    for a, b in combinations(names, 2):
        pair = data[[a, b]].dropna()
        n = len(pair)
        sizes.loc[a, b] = sizes.loc[b, a] = n
        r = p = np.nan
        if n < 3 or pair[a].nunique() < 2 or pair[b].nunique() < 2:
            notes.append(('unavailable_pair', a, b))
        else:
            r, p = functions[method](pair[a].to_numpy(), pair[b].to_numpy())
        coefficients.loc[a, b] = coefficients.loc[b, a] = r
        pvalues.loc[a, b] = pvalues.loc[b, a] = p
    return coefficients, pvalues, sizes, notes


def partial_statistics(data, names, controls, method):
    if method not in ('pearson', 'spearman'):
        raise ValueError('Kendallの偏相関は非対応です。統御変数を外してください。')
    complete = data[names + controls].dropna()
    n, k = len(complete), len(controls)
    df = n - k - 2
    matrix = np.full((len(names), len(names)), np.nan)
    np.fill_diagonal(matrix, 1)
    coefficients = pd.DataFrame(matrix, index=names, columns=names)
    pvalues = pd.DataFrame(np.nan, index=names, columns=names)
    notes = []
    if df <= 0:
        notes.append(('insufficient_sample', n, k, df))
        return coefficients, pvalues, n, df, notes
    values = complete.rank(method='average') if method == 'spearman' else complete
    centered = values - values.mean()
    control_values = centered[controls].to_numpy(dtype=float)
    scales = np.linalg.norm(control_values, axis=0)
    if np.any(scales == 0):
        notes.append(('constant_control',))
        return coefficients, pvalues, n, df, notes
    design = np.column_stack([np.ones(n), control_values / scales])
    if np.linalg.matrix_rank(design) < k + 1:
        notes.append(('dependent_controls',))
        return coefficients, pvalues, n, df, notes
    # Normalize targets as well, to detect zero residual variance across units.
    targets = centered[names].to_numpy(dtype=float)
    norms = np.linalg.norm(targets, axis=0)
    normalized = targets / np.where(norms > 0, norms, 1)
    residuals = _residualize(normalized, design)
    residual_norms = np.linalg.norm(residuals, axis=0)
    valid = (norms > 0) & (residual_norms > 1e-10)
    for i, name in enumerate(names):
        if not valid[i]:
            notes.append(('zero_residual_variance', name))
    for i, j in combinations(range(len(names)), 2):
        if not valid[i] or not valid[j]:
            continue
        r = float(np.clip(np.dot(residuals[:, i], residuals[:, j]) /
                          (residual_norms[i] * residual_norms[j]), -1, 1))
        p = 0.0 if abs(r) >= 1 else float(2 * stats.t.sf(abs(r) * np.sqrt(df / (1 - r*r)), df))
        coefficients.iloc[i, j] = coefficients.iloc[j, i] = r
        pvalues.iloc[i, j] = pvalues.iloc[j, i] = p
    return coefficients, pvalues, n, df, notes


def _residualize(targets, design):
    # Regress each target on the same intercept and control columns.
    weights = np.linalg.lstsq(design, targets, rcond=None)[0]
    return targets - design @ weights


def summarize_values(values):
    values = np.asarray(values, dtype=float)
    return {'n': len(values), 'mean': np.mean(values),
            'sd': np.std(values, ddof=1) if len(values) > 1 else np.nan,
            'median': np.median(values), 'q1': np.quantile(values, .25),
            'q3': np.quantile(values, .75), 'min': np.min(values), 'max': np.max(values)}


def relative_effect(a, b):
    """P(A<B)+.5 P(A=B), via pooled midranks without an n(A)*n(B) array."""
    ranks = stats.rankdata(np.concatenate([a, b]), method='average')
    u_a = ranks[:len(a)].sum() - len(a) * (len(a) + 1) / 2
    return float(np.clip(1 - u_a / (len(a) * len(b)), 0, 1))


def two_sample_statistics(groups, method):
    if len(groups) != 2:
        raise ValueError('Brunner–Munzel・Mann–Whitney U検定には、欠損除外後にちょうど2群が必要です。')
    (name_a, a), (name_b, b) = groups
    notes = []
    statistic = pvalue = np.nan
    computation = 't_approximation'
    if method == 'brunner_munzel':
        if min(len(a), len(b)) < 10:
            notes.append('small_brunner_munzel_sample')
        if min(len(a), len(b)) < 2:
            notes.append('insufficient_group')
        else:
            statistic, pvalue = stats.brunnermunzel(a, b, alternative='two-sided', distribution='t')
            if not np.isfinite(statistic) or not np.isfinite(pvalue):
                statistic = pvalue = np.nan
                notes.append('undefined_variance')
    elif method == 'mann_whitney':
        pooled = np.concatenate([a, b])
        ties = len(np.unique(pooled)) != len(pooled)
        computation = 'exact' if min(len(a), len(b)) <= 8 and not ties else 'asymptotic'
        statistic, pvalue = stats.mannwhitneyu(a, b, alternative='two-sided', method=computation, use_continuity=True)
        notes.append('mann_whitney_method')
        if len(np.unique(pooled)) == 1:
            notes.append('all_equal')
    else:
        raise ValueError('独立2群の検定方法が不正です。')
    output = {'group_a': name_a, 'group_b': name_b, 'statistic': statistic,
              'pvalue': pvalue, 'relative_effect': relative_effect(a, b), 'computation': computation}
    return output, notes


def dunn_statistics(groups):
    """Dunn pooled midrank z, tie-corrected variance, Holm over all pairs."""
    pooled = np.concatenate([values for _, values in groups])
    ranks = stats.rankdata(pooled, method='average')
    n = len(pooled)
    _, tie_counts = np.unique(pooled, return_counts=True)
    variance = n * (n + 1) / 12 - np.sum(tie_counts.astype(float)**3 - tie_counts) / (12 * (n - 1))
    means, start = [], 0
    for _, values in groups:
        means.append(np.mean(ranks[start:start + len(values)]))
        start += len(values)
    rows = []
    for i, j in combinations(range(len(groups)), 2):
        se = np.sqrt(max(0, variance) * (1 / len(groups[i][1]) + 1 / len(groups[j][1])))
        z = (means[i] - means[j]) / se if se > 0 else np.nan
        p = float(2 * stats.norm.sf(abs(z))) if np.isfinite(z) else np.nan
        rows.append({'group_a': groups[i][0], 'group_b': groups[j][0], 'z': z, 'pvalue': p})
    output = pd.DataFrame(rows)
    raw = output['pvalue'].to_numpy()
    adjusted = np.full(len(raw), np.nan)
    valid = np.flatnonzero(np.isfinite(raw))
    order = valid[np.argsort(raw[valid], kind='stable')]
    if len(order):
        # The family size remains the total number of planned pair comparisons.
        adjusted[order] = np.minimum(1, np.maximum.accumulate(raw[order] * (len(raw) - np.arange(len(order)))))
    output['adjusted_pvalue'] = adjusted
    output['decision'] = ['unavailable' if not np.isfinite(p) else 'significant' if p < .05 else 'not_significant' for p in adjusted]
    return output


def kruskal_statistics(groups):
    if len(groups) < 3:
        raise ValueError('Kruskal–Wallis検定は、この画面では欠損除外後に3群以上が必要です。')
    arrays = [values for _, values in groups]
    n, k = sum(map(len, arrays)), len(arrays)
    notes = []
    h = p = np.nan
    if np.unique(np.concatenate(arrays)).size < 2:
        notes.append('all_equal')
    else:
        h, p = stats.kruskal(*arrays)
    if min(map(len, arrays)) < 5:
        notes.append('small_kruskal_sample')
    return {'statistic': h, 'df': k - 1, 'pvalue': p, 'epsilon_squared': np.clip(h/(n-1), 0, 1)}, notes


def paired_statistics(a, b, decimals=None):
    # The direction is always second minus first, including the descriptive table.
    difference = np.asarray(b, dtype=float) - np.asarray(a, dtype=float)
    if not np.isfinite(difference).all():
        raise ValueError('差が数値の範囲を超えました。測定値の単位・大きさを見直してください。')
    if decimals is not None:
        difference = np.round(difference, decimals)
    nonzero = difference[difference != 0]
    zeros = len(difference) - len(nonzero)
    ties = len(np.unique(np.abs(nonzero))) != len(nonzero)
    notes = []
    statistic = pvalue = np.nan
    method = 'unavailable'
    if len(difference) < 2 or not len(nonzero):
        notes.append('insufficient_nonzero_pairs')
    else:
        method = 'exact' if len(difference) <= 50 and not zeros and not ties else 'approx'
        statistic, pvalue = stats.wilcoxon(difference, zero_method='wilcox', correction=False, alternative='two-sided', method=method)
        notes.append('wilcoxon_method')
        if method == 'approx' and len(nonzero) < 10:
            notes.append('small_wilcoxon_sample')
    if decimals is not None:
        notes.append('rounded_difference')
    return {'n': len(difference), 'zero_count': zeros, 'nonzero_count': len(nonzero),
            'ties': bool(ties), 'statistic': statistic, 'pvalue': pvalue, 'computation': method}, difference, notes

# Legacy entry points keep the original tuple and display formats.
def correlation_matrices(data, names, method):
    from statistical_extension_display import correlation_notes

    r, p, n, diagnostics = correlation_statistics(data, names, method)
    return r, p, n, correlation_notes(diagnostics)


def partial_matrices(data, names, controls, method):
    from statistical_extension_display import correlation_notes

    r, p, n, df, diagnostics = partial_statistics(data, names, controls, method)
    return r, p, n, df, correlation_notes(diagnostics)


def descriptive(values):
    from statistical_extension_display import DESCRIPTIVE_LABELS

    return {DESCRIPTIVE_LABELS[key]: value for key, value in summarize_values(values).items()}


def two_sample_test(groups, method):
    from statistical_extension_display import display_test, test_notes

    result, diagnostics = two_sample_statistics(groups, method)
    return display_test('two_sample', result), test_notes('two_sample', diagnostics)


def dunn_holm(groups):
    from statistical_extension_display import display_dunn

    return display_dunn(dunn_statistics([(str(name), values) for name, values in groups]))


def kruskal_test(groups):
    from statistical_extension_display import display_test, test_notes

    result, diagnostics = kruskal_statistics(groups)
    return display_test('kruskal', result), test_notes('kruskal', diagnostics)


def paired_test(a, b, decimals=None):
    from statistical_extension_display import display_test, test_notes

    result, difference, diagnostics = paired_statistics(a, b, decimals)
    return display_test('paired', result), difference, test_notes('paired', diagnostics, decimals)
