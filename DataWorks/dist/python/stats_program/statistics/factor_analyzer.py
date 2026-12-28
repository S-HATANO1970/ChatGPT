"""Exploratory factor analysis with parallel analysis, PAF and Varimax or Promax."""
import numpy as np
import pandas as pd

import efa
from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer


class FactorAnalyzer(BaseAnalyzer):
    def analyze(self, *, mode='auto', factors=None, matrix_method='pearson', ordinal=(), rotation='promax') -> AnalysisOutput:
        """Return diagnostics and the fitted factor structure when extraction succeeds."""
        data = self.X
        if data.select_dtypes(include='number', exclude='complex').shape != data.shape:
            raise ValueError('探索的因子分析には量的変数を3〜20個選択してください。')
        data = data.replace([np.inf, -np.inf], np.nan).dropna()
        repetitions = efa.PARALLEL_REPETITIONS
        if matrix_method=='pearson':
            service = efa.FactorAnalyzerService(data)
            reference = efa.parallel_analysis(service.n, service.p)
        else:
            from stats_program.scale_matrix_analyzer import ScaleMatrixAnalyzer
            if len(data)<=data.shape[1]:
                raise ValueError('変数数を超える有効行が必要です。')
            matrices = ScaleMatrixAnalyzer(self.dataset).analyze(
                method=matrix_method, ordinal=ordinal, repetitions=repetitions).results
            service = efa.FactorAnalyzerService(data, matrices['matrix'])
            reference = matrices['reference']
        recommended = int(np.count_nonzero(service.eigenvalues > reference))
        limit = efa.max_factors(service.p)
        if mode not in ('auto', 'manual'):
            raise ValueError('因子数の指定方法を選択してください。')
        if mode == 'manual':
            if (isinstance(factors, (bool, np.bool_)) or not isinstance(factors, (int, np.integer))
                    or not 1 <= factors <= limit):
                raise ValueError(f'因子数は1〜{limit}の整数で指定してください。')
        count = recommended if mode == 'auto' else factors

        fit, fit_error = None, None
        if 1 <= count <= limit:
            try:
                pattern, phi, communalities = service.fit(count, rotation)
            except (ValueError, np.linalg.LinAlgError) as exc:
                fit_error = str(exc)
            else:
                fit = self._describe_solution(data.columns, pattern, phi, communalities)

        self.results = {
            'n': service.n,
            'p': service.p,
            'correlation': pd.DataFrame(service.correlation, index=data.columns, columns=data.columns),
            'kmo': service.kmo,
            'diagnostics': service.diagnostics,
            'parallel_analysis': pd.DataFrame({'eigenvalue': service.eigenvalues, 'reference': reference},
                                              index=pd.RangeIndex(1, service.p + 1)),
            'parallel_repetitions': efa.PARALLEL_REPETITIONS,
            'recommended': recommended,
            'factor_limit': limit,
            'requested': count,
            'mode': mode,
            'solution': fit,
            'extraction_error': fit_error,
        }
        return AnalysisOutput(self.results)

    @staticmethod
    def _describe_solution(names, pattern, phi, communalities):
        count = pattern.shape[1]
        factors = pd.RangeIndex(1, count + 1)
        magnitude = np.abs(pattern)
        membership = np.argmax(magnitude, axis=1)
        strongest = magnitude.max(axis=1)
        return {
            'pattern': pd.DataFrame(pattern, index=names, columns=factors),
            'factor_correlations': pd.DataFrame(phi, index=factors, columns=factors),
            'communalities': pd.Series(communalities, index=names),
            'low_communality': communalities < .20,
            'high_factor_correlation': np.any(np.abs(phi[np.triu_indices(count, 1)]) >= .85),
            'primary_factor': membership + 1,
            'salient': magnitude >= .30,
            'item_order': sorted(range(len(names)), key=lambda i: (membership[i], -strongest[i])),
        }
