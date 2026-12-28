import unittest
import warnings

import numpy as np
import pandas as pd
from scipy import stats

from stats_program.analysis_output import AnalysisOutput
from stats_program.brunner_munzel_analyzer import BrunnerMunzelAnalyzer
from stats_program.correlation_analyzer import CorrelationAnalyzer
from stats_program.kruskal_wallis_analyzer import KruskalWallisAnalyzer
from stats_program.mann_whitney_analyzer import MannWhitneyAnalyzer
from stats_program.partial_correlation_analyzer import PartialCorrelationAnalyzer
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.wilcoxon_signed_rank_analyzer import WilcoxonSignedRankAnalyzer


class RankAnalyzerTests(unittest.TestCase):
    def test_pairwise_correlations_keep_rows_available_for_other_pairs(self):
        data = pd.DataFrame({'x': [-2., -1., 0., 1., 2., np.inf], 'positive': [-4, -2, 0, 2, 4, 6],
                             'negative': [2, 1, 0, -1, -2, -3], 'orthogonal': [4, 1, 0, 1, 4, 9],
                             'constant': [1]*6, 'sparse': [1., 2., np.nan, np.nan, np.nan, np.nan]})
        analyzer = CorrelationAnalyzer(StatisticalDataset(data))
        for method, reference in [('pearson', stats.pearsonr), ('spearman', stats.spearmanr), ('kendall', stats.kendalltau)]:
            with self.subTest(method=method):
                output = analyzer.analyze(method)
                self.assertIsInstance(output, AnalysisOutput)
                result = output.results
                r, p, n = result['coefficients'], result['pvalues'], result['sample_sizes']
                self.assertEqual(n.loc['x', 'positive'], 5)
                self.assertEqual(n.loc['positive', 'negative'], 6)
                self.assertAlmostEqual(r.loc['x', 'positive'], 1)
                self.assertAlmostEqual(r.loc['x', 'negative'], -1)
                expected = reference(data.x.iloc[:5], data.orthogonal.iloc[:5])
                self.assertAlmostEqual(r.loc['x', 'orthogonal'], expected.statistic)
                self.assertAlmostEqual(p.loc['x', 'orthogonal'], expected.pvalue)
                self.assertAlmostEqual(r.loc['x', 'orthogonal'], 0)
                self.assertTrue(np.isnan(r.loc['x', 'constant']) and np.isnan(p.loc['x', 'sparse']))
                self.assertEqual(r.loc['constant', 'constant'], 1)
                self.assertIn(('constant_variable', 'constant'), result['diagnostics'])
        with self.assertRaises(ValueError):
            analyzer.analyze('unknown')

    def test_partial_matches_residual_correlation_on_common_cases(self):
        rng = np.random.default_rng(73)
        data = pd.DataFrame(rng.normal(size=(40, 4)), columns=['x', 'y', 'control', 'extra'])
        data['x'] += 3*data.control
        data['y'] -= 4*data.control
        data.loc[0, 'x'] = np.nan
        data.loc[1, 'extra'] = np.inf
        analyzer = PartialCorrelationAnalyzer(StatisticalDataset(data))
        for method in ('pearson', 'spearman'):
            result = analyzer.analyze(method, controls=['control', 'extra']).results
            values = data.iloc[2:]
            if method == 'spearman':
                values = values.rank()
            # The inverse covariance gives an independent reference for partial r.
            precision = np.linalg.inv(values.cov())
            expected = -precision[0, 1] / np.sqrt(precision[0, 0]*precision[1, 1])
            self.assertEqual((result['n'], result['excluded'], result['df']), (38, 2, 34))
            self.assertAlmostEqual(result['coefficients'].loc['x', 'y'], expected)
            self.assertAlmostEqual(result['pvalues'].loc['x', 'y'], 2*stats.t.sf(abs(expected)*np.sqrt(34/(1-expected**2)), 34))
        with self.assertRaisesRegex(ValueError, 'Kendall'):
            analyzer.analyze('kendall', controls=['control'])

    def test_partial_reports_degenerate_designs(self):
        data = pd.DataFrame({'x': [1, 2, 4, 1, 5], 'y': [8, 6, 7, 3, 1], 'z': range(5)})
        cases = [(data.iloc[:3], ['z'], 'insufficient_sample'),
                 (data.assign(z=1), ['z'], 'constant_control'),
                 (data.assign(w=2*data.z), ['z', 'w'], 'dependent_controls'),
                 (data.assign(x=2*data.z), ['z'], 'zero_residual_variance')]
        for frame, controls, diagnostic in cases:
            result = PartialCorrelationAnalyzer(StatisticalDataset(frame)).analyze(controls=controls).results
            self.assertIn(diagnostic, [item[0] for item in result['diagnostics']])
            self.assertTrue(np.isnan(result['coefficients'].loc['x', 'y']))

    def grouped(self, **groups):
        rows = [(label, value) for label, values in groups.items() for value in values]
        return StatisticalDataset(pd.DataFrame(rows, columns=['group', 'value']), y='value', x='group')

    def test_brunner_munzel_reference_and_unavailable_cases(self):
        a, b = [1, 4, 6, 9], [2, 5, 8, 10]
        result = BrunnerMunzelAnalyzer(self.grouped(B=b, A=a + [np.nan, np.inf])).analyze().results
        expected = stats.brunnermunzel(a, b)
        self.assertEqual(result['test']['group_a'], 'A')
        self.assertEqual(result['descriptive'].loc['A', 'n'], 4)
        self.assertAlmostEqual(result['test']['statistic'], expected.statistic)
        self.assertAlmostEqual(result['test']['pvalue'], expected.pvalue)
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', RuntimeWarning)
            for dataset in (self.grouped(A=[1], B=b), self.grouped(A=[2, 2], B=[2, 2])):
                unavailable = BrunnerMunzelAnalyzer(dataset).analyze().results
                self.assertFalse(unavailable['available'])
                self.assertTrue(np.isnan(unavailable['test']['pvalue']))
                self.assertTrue(np.isfinite(unavailable['test']['relative_effect']))
        with self.assertRaisesRegex(ValueError, '2群'):
            BrunnerMunzelAnalyzer(self.grouped(A=a)).analyze()

    def test_mann_whitney_exact_and_tied_cases(self):
        for a, b, method in [([1], [2, 5, 8], 'exact'), ([1, 2, 2], [2, 4, 7], 'asymptotic'),
                             ([1, 1], [1, 1], 'asymptotic')]:
            test = MannWhitneyAnalyzer(self.grouped(A=a, B=b)).analyze().results['test']
            expected = stats.mannwhitneyu(a, b, method=method)
            self.assertEqual(test['computation'], method)
            self.assertAlmostEqual(test['statistic'], expected.statistic)
            self.assertAlmostEqual(test['pvalue'], expected.pvalue)
        with self.assertRaisesRegex(ValueError, '2群'):
            MannWhitneyAnalyzer(self.grouped(A=[1], B=[2], C=[3])).analyze()

    def test_kruskal_dunn_even_when_omnibus_is_not_significant(self):
        a, b, c = [1, 2, 3], [2, 3, 4], [3, 4, 5]
        analyzer = KruskalWallisAnalyzer(self.grouped(A=a, B=b, C=c))
        result = analyzer.analyze().results
        expected = stats.kruskal(a, b, c)
        self.assertAlmostEqual(result['test']['statistic'], expected.statistic)
        self.assertAlmostEqual(result['test']['pvalue'], expected.pvalue)
        self.assertGreater(expected.pvalue, .05)
        raw = result['comparisons']['pvalue'].to_numpy()
        order = np.argsort(raw)
        holm = np.minimum(1, np.maximum.accumulate(raw[order] * np.array([3, 2, 1])))
        np.testing.assert_allclose(result['comparisons']['adjusted_pvalue'].to_numpy()[order], holm)
        self.assertIsNone(analyzer.analyze(dunn=False).results['comparisons'])
        equal = KruskalWallisAnalyzer(self.grouped(A=[1], B=[1, 1], C=[1])).analyze().results
        self.assertFalse(equal['available'])
        self.assertTrue(equal['comparisons']['adjusted_pvalue'].isna().all())
        with self.assertRaisesRegex(ValueError, '3群'):
            KruskalWallisAnalyzer(self.grouped(A=a, B=b)).analyze()

    def test_wilcoxon_rounding_ties_and_zero_differences(self):
        first = [0., 0., 0., 3., np.nan, 1.]
        second = [.101, -.102, .004, 4.4, 1., np.inf]
        dataset = StatisticalDataset(pd.DataFrame({'first': first, 'second': second}), y='first', x='second')
        analyzer = WilcoxonSignedRankAnalyzer(dataset)
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', UserWarning)
            result = analyzer.analyze(decimals=2).results
            expected = stats.wilcoxon([.1, -.1, 0, 1.4], method='approx')
        np.testing.assert_allclose(result['differences'], [.1, -.1, 0, 1.4])
        self.assertEqual(result['test']['n'], 4)
        self.assertEqual(result['test']['zero_count'], 1)
        self.assertTrue(result['test']['ties'])
        self.assertAlmostEqual(result['test']['statistic'], expected.statistic)
        self.assertAlmostEqual(result['test']['pvalue'], expected.pvalue)
        equal = StatisticalDataset(pd.DataFrame({'first': [1, 2], 'second': [1, 2]}), y='first', x='second')
        self.assertFalse(WilcoxonSignedRankAnalyzer(equal).analyze().results['available'])
        with self.assertRaisesRegex(ValueError, '丸め桁数'):
            analyzer.analyze(decimals=13)


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(RankAnalyzerTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
