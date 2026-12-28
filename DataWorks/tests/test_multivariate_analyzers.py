import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

from stats_program.analysis_output import AnalysisOutput
from stats_program.factor_analyzer import FactorAnalyzer
from stats_program.pca_analyzer import PCAAnalyzer
from stats_program.statistical_dataset import StatisticalDataset


class MultivariateAnalyzerTests(unittest.TestCase):
    def test_pca_matches_correlation_and_preserves_complete_row_indices(self):
        frame = pd.DataFrame({'x': [1., 2., np.inf, 3., 4., np.nan],
                              'y': [40., 10., 5., 30., 20., 60.]}, index=list('abcdef'))
        output = PCAAnalyzer(StatisticalDataset(frame)).analyze()
        self.assertIsInstance(output, AnalysisOutput)
        result = output.results
        observed = frame.loc[list('abde')]
        expected = np.linalg.eigvalsh(observed.corr())[::-1]
        np.testing.assert_allclose(result['spectrum']['eigenvalue'], expected)
        self.assertEqual(result['scores'].index.tolist(), list('abde'))
        standardized = (observed - observed.mean()) / observed.std(ddof=1)
        np.testing.assert_allclose(result['scores'], standardized @ result['coefficients'], atol=1e-12)
        np.testing.assert_allclose(result['loadings'], result['coefficients'] * np.sqrt(expected))

    def test_factor_analyzer_recovers_two_factors_and_uses_complete_cases(self):
        rng = np.random.default_rng(102)
        latent = rng.multivariate_normal([0, 0], [[1, .40], [.40, 1]], 650)
        frame = pd.DataFrame({f'x{factor}{item}': .8*latent[:, factor] + rng.normal(0, .6, 650)
                              for factor in range(2) for item in range(4)})
        frame.iloc[0, 0] = np.inf
        frame.iloc[1, 1] = np.nan
        output = FactorAnalyzer(StatisticalDataset(frame)).analyze()
        self.assertIsInstance(output, AnalysisOutput)
        result = output.results
        self.assertEqual((result['n'], result['recommended']), (648, 2))
        np.testing.assert_allclose(result['correlation'], frame.iloc[2:].corr())
        fit = result['solution']
        primary = fit['primary_factor']
        self.assertEqual(set(primary[:4]), {primary[0]})
        self.assertEqual(set(primary[4:]), {primary[4]})
        self.assertNotEqual(primary[0], primary[4])
        pattern = fit['pattern'].to_numpy()
        phi = fit['factor_correlations'].to_numpy()
        self.assertAlmostEqual(abs(phi[0, 1]), .40, delta=.15)
        np.testing.assert_allclose(fit['communalities'], np.diag(pattern @ phi @ pattern.T))

    def test_factor_diagnostics_remain_available_when_extraction_fails(self):
        rng = np.random.default_rng(17)
        frame = pd.DataFrame(rng.normal(size=(40, 4)))
        analyzer = FactorAnalyzer(StatisticalDataset(frame))
        with patch('efa.principal_axis', side_effect=ValueError('test extraction failure')):
            results = analyzer.analyze(mode='manual', factors=1).results
        self.assertIsNone(results['solution'])
        self.assertEqual(results['extraction_error'], 'test extraction failure')
        self.assertEqual(len(results['parallel_analysis']), 4)
        self.assertIn('small_sample', results['diagnostics'])


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(MultivariateAnalyzerTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
