"""Goodman RC association models for individual records."""
import numpy as np
import pandas as pd
from .base_analyzer import BaseAnalyzer
from .analysis_output import AnalysisOutput
from .contingency_model_utils import counts, table, diagnostics, summarize, failed_fit, table_diagnostics
from .rc_optimizer import fit_rc


class RCAssociationAnalyzer(BaseAnalyzer):
    """Unweighted, centered unit-length scores. No monotonicity constraints.

    x gives rows, y gives columns. Only nonsaturated ranks are fitted.
    No chi-square difference tests for changing rank.
    """
    def __init__(self, dataset, dimensions=(1,), *, max_iter=2500, tolerance=1e-8,
                 random_state=42, n_starts=8):
        super().__init__(dataset)
        self.n, self.levels = counts(self, (2,))
        self.dimensions = [dimensions] if isinstance(dimensions, int) else list(dimensions)
        if not self.dimensions or any(type(d) is not int or not 1 <= d < min(self.n.shape)-1
                                      for d in self.dimensions):
            raise ValueError('RC rank must be positive and below min(rows, columns) - 1.')
        if n_starts < 1 or max_iter < 1 or not 0 < tolerance < 1:
            raise ValueError('Invalid iteration settings.')
        self.options = dict(starts=n_starts, seed=random_state, max_iter=max_iter, tolerance=tolerance)

    def analyze(self) -> AnalysisOutput:
        n, levels = self.n, self.levels
        r, c = n.shape
        fits = {}
        warm = None
        for d in sorted(set(self.dimensions) | ({1} if 2 in self.dimensions else set())):
            try:
                solution, trials = fit_rc(n, d, warm=warm if d == 2 else None, **self.options)
            except (np.linalg.LinAlgError, FloatingPointError):
                solution, trials = None, []
            if d == 1 and solution is not None and solution[0].min() > 0:
                warm = solution[0]
            if d not in self.dimensions:
                continue
            status = dict(trials=pd.DataFrame(trials), max_iter=self.options['max_iter'],
                          converged_starts=sum(t['converged'] for t in trials))
            if solution is None:
                reasons = '、'.join(dict.fromkeys(t['reason'] for t in trials)) or '数値計算が不安定'
                result = failed_fit(f'未収束（{reasons}）。度数0の偏りや極端に強い関連が影響する場合があります。')
                result.update(status, objective_spread=None)
                fits[f'rc{d}'] = result
                continue
            mu, u, phi, v, steps, losses = solution
            k = r+c-1 + d*(r+c-2-d)
            regular = phi[-1] > 1e-6 and mu.min() > 1e-8
            result = diagnostics(n, mu, levels, k, regular=regular)
            axes = [f'axis{i+1}' for i in range(d)]
            result.update(row_scores=pd.DataFrame(u, index=levels[0], columns=axes),
                          column_scores=pd.DataFrame(v, index=levels[1], columns=axes),
                          association_parameters=pd.Series(phi, index=axes),
                          iterations=steps, **status,
                          objective_spread=np.ptp(losses))
            if len(losses) < self.options['starts'] or np.ptp(losses) > 1e-5:
                result['warnings'].append('Some starts failed or reached different solutions.')
            if (n == 0).any():
                result['warnings'].append('Zero cells: verify stability of the finite RC estimates.')
            fits[f'rc{d}'] = result
        self.results = dict(observed_counts=table(n, levels), table_diagnostics=table_diagnostics(n),
                            model_comparison=summarize(fits), **fits)
        return AnalysisOutput(self.results)
