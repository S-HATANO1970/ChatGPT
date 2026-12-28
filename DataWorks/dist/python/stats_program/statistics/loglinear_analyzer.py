"""Hierarchical log-linear models by iterative proportional fitting (IPF)."""
import re
from itertools import combinations
from math import prod

import numpy as np
import pandas as pd
from scipy.stats import chi2

from .base_analyzer import BaseAnalyzer
from .analysis_output import AnalysisOutput
from .contingency_model_utils import counts, table, diagnostics, adjusted, summarize, failed_fit, table_diagnostics


def _terms(model, letters):
    if model == 'independence':
        model = ''.join(f'[{c}]' for c in letters)
    elif model == 'saturated':
        model = f'[{letters}]'
    if not re.fullmatch(r'(\[[ABC]+\])+', model):
        raise ValueError(f'Unknown model: {model}')
    groups = re.findall(r'\[([ABC]+)\]', model)
    if set(''.join(groups)) != set(letters) or any(len(set(g)) != len(g) for g in groups):
        raise ValueError(f'Invalid generating classes: {model}')
    return {term for g in groups for size in range(1, len(g)+1)
            for term in combinations(sorted(letters.index(c) for c in g), size)}


def _ipf(n, terms, max_iter, tolerance):
    margins = []
    for term in sorted(terms):
        if any(set(term) < set(other) for other in terms):
            continue
        axes = tuple(i for i in range(n.ndim) if i not in term)
        margins.append((axes, n.sum(axis=axes, keepdims=True)))
    mu = np.full_like(n, n.mean())
    for step in range(1, max_iter+1):
        for axes, target in margins:
            current = mu.sum(axis=axes, keepdims=True)
            mu *= np.divide(target, current, out=np.zeros_like(target), where=current > 0)
        if all(np.allclose(mu.sum(axis=a, keepdims=True), t, rtol=tolerance, atol=tolerance)
               for a, t in margins):
            return mu, step
    raise RuntimeError('IPF did not converge; check sparse margins or increase max_iter.')


def _scores(level, spec):
    if isinstance(spec, str):
        if spec == 'equal':
            return np.arange(1, len(level)+1, dtype=float)
        if spec != 'numeric':
            raise ValueError('Use equal, numeric or a sequence of scores.')
        spec = level
    values = np.asarray(spec, float)
    if values.shape != (len(level),) or not np.isfinite(values).all() or not np.ptp(values):
        raise ValueError('Scores must be finite, nonconstant and match the category order.')
    return values


class LogLinearAnalyzer(BaseAnalyzer):
    """A=x[0], B=y, C=x[1]. Supply individual records, not aggregated counts.

    models accepts independence, saturated, linear_by_linear (two-way only)
    or hierarchical generators such as [AC][BC]. Score sequences follow the
    observed table order. Structural zeros are not supported.
    """
    def __init__(self, dataset, models=None, *, row_scores='equal', column_scores='equal',
                 residual_adjustment='none', max_iter=1000, tolerance=1e-9):
        super().__init__(dataset)
        self.n, self.levels = counts(self, (2, 3))
        if models is None:
            models = ['independence', 'saturated']
        self.models = [models] if isinstance(models, str) else list(models)
        if not self.models or len(set(self.models)) != len(self.models):
            raise ValueError('Select distinct models.')
        if residual_adjustment not in ('none', 'holm') or max_iter < 1 or not 0 < tolerance < 1:
            raise ValueError('Invalid adjustment or iteration settings.')
        self.adjustment = residual_adjustment
        self.max_iter, self.tolerance = max_iter, tolerance
        self.scores = row_scores, column_scores

    def _linear(self):
        import statsmodels.api as sm
        n = self.n
        if n.ndim != 2:
            raise ValueError('linear_by_linear requires a two-way table.')
        u, v = [_scores(level, spec) for level, spec in zip(self.levels, self.scores)]
        i, j = np.indices(n.shape).reshape(2, -1)
        design = np.column_stack([np.eye(len(u))[i], np.eye(len(v))[j, 1:],
                                  (u[i]-u.mean())*(v[j]-v.mean())])
        fit = sm.GLM(n.ravel(), design, family=sm.families.Poisson()).fit(
            maxiter=self.max_iter, tol=self.tolerance)
        mu = fit.mu.reshape(n.shape)
        if not fit.converged or not np.isfinite(mu).all() or mu.min() < 1e-12:
            raise RuntimeError('No stable finite linear-by-linear fit.')
        result = diagnostics(n, mu, self.levels, design.shape[1])
        result.update(phi=fit.params[-1], row_scores=pd.Series(u, index=self.levels[0]),
                      column_scores=pd.Series(v, index=self.levels[1]),
                      iterations=fit.fit_history['iteration'])
        if design.shape[1] < n.size:
            adjusted(result, self.levels, fit.get_hat_matrix_diag().reshape(n.shape), self.adjustment)
        return result

    def analyze(self) -> AnalysisOutput:
        n, levels = self.n, self.levels
        letters = 'ABC'[:n.ndim]
        fits, spaces = {}, {}
        for key in self.models:
            if key == 'linear_by_linear':
                try:
                    fits[key] = self._linear()
                except (RuntimeError, np.linalg.LinAlgError, FloatingPointError):
                    fits[key] = failed_fit('線形×線形の推定が収束しませんでした。度数の偏りと得点を確認してください。')
                spaces[key] = {(0,), (1,), ('linear',)}
                continue
            terms = _terms(key, letters)
            spaces[key] = set(terms)
            if (0, 1) in terms and n.ndim == 2:
                spaces[key].add(('linear',))
            k = 1 + sum(prod(n.shape[i]-1 for i in term) for term in terms)
            try:
                mu, steps = _ipf(n, terms, self.max_iter, self.tolerance)
            except (RuntimeError, FloatingPointError):
                fits[key] = failed_fit('反復比例調整が収束しませんでした。周辺度数の偏りを確認してください。')
                continue
            result = diagnostics(n, mu, levels, k, regular=bool(mu.min() > 0))
            result['iterations'] = steps
            if n.ndim == 2 and k < n.size:
                h = 1-(1-n.sum(1, keepdims=True)/n.sum())*(1-n.sum(0)/n.sum())
                adjusted(result, levels, h, self.adjustment)
            fits[key] = result
        tests = []
        for a, b in combinations(fits, 2):
            if not fits[a]['converged'] or not fits[b]['converged']:
                continue
            if spaces[b] < spaces[a]:
                a, b = b, a
            if not spaces[a] < spaces[b]:
                continue
            small, large = [fits[x]['goodness_of_fit'] for x in (a, b)]
            df = small['df'] - large['df']
            if df > 0:
                delta = max(0., small['G2']-large['G2'])
                valid = np.isfinite(small['p_value']) and (not large['df'] or np.isfinite(large['p_value']))
                tests.append((a, b, delta, df, chi2.sf(delta, df) if valid else np.nan))
        self.results = dict(observed_counts=table(n, levels),
                            variables={c: level.name for c, level in zip(letters, levels)},
                            table_diagnostics=table_diagnostics(n), model_comparison=summarize(fits), model_tests=pd.DataFrame(
                                tests, columns=['reduced', 'full', 'delta_G2', 'df', 'p_value']), **fits)
        return AnalysisOutput(self.results)
