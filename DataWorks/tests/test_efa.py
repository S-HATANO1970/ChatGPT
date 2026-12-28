import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

import efa
import web_core as core


class EFATests(unittest.TestCase):
    def data(self, count):
        rng = np.random.default_rng(102)
        n = 650
        covariance = np.full((count, count), .40)
        np.fill_diagonal(covariance, 1)
        latent = rng.multivariate_normal(np.zeros(count), covariance, n)
        columns = {}
        for factor in range(count):
            for item in range(4):
                sign = -1 if item == 3 else 1
                columns[f'質問{factor+1}の{item+1}'] = sign*.8*latent[:, factor] + rng.normal(0, .6, n)
        return pd.DataFrame(columns)

    def analyze(self, data, **settings):
        core.load_csv(data.to_csv(index=False).encode(), '因子分析.csv')
        return core.analyze(dict(method='efa', predictors=list(data), **settings))

    def test_varimax(self):
        data = self.data(2)
        result = self.analyze(data, rotation='varimax')
        self.assertEqual(dict(result['tables'][0]['rows'])['回転法'], 'Varimax')
        self.assertNotIn('Promax', str(result['tables']))
        service = efa.FactorAnalyzerService(data)
        pattern, phi, communalities = service.fit(2, 'varimax')
        np.testing.assert_array_equal(phi, np.eye(2))
        np.testing.assert_allclose((pattern**2).sum(axis=1), communalities)
        np.testing.assert_allclose(communalities, service.fit(2)[2])

    def test_recover_two_and_three_correlated_factors(self):
        for count in (2, 3):
            data = self.data(count)
            result = self.analyze(data)
            overview = dict(result['tables'][0]['rows'])
            self.assertEqual(overview['推奨因子数（目安）'], count)
            self.assertEqual(overview['抽出した因子数'], count, result['warnings'])
            self.assertEqual(overview['回転法'], 'Promax')
            self.assertEqual(len(result['graphs']), 1)
            self.assertTrue(result['graphs'][0]['png'].startswith('iVBOR'))
            self.assertFalse(any('Glyph' in note for note in result['warnings']))
            by_title = {t['title']:t for t in result['tables']}
            observed = {frozenset(row[0] for row in by_title[f'因子{i+1}']['rows']) for i in range(count)}
            expected = {frozenset(data.columns[4*i:4*i+4]) for i in range(count)}
            self.assertEqual(observed, expected)
            matrix = by_title['因子負荷量行列（パターン行列）']['rows']
            pattern = np.array([row[1:] for row in matrix])
            self.assertTrue((pattern < -.65).any())
            phi = np.array([row[1:] for row in by_title['因子間相関']['rows']])
            np.testing.assert_allclose(np.diag(phi), 1, atol=1e-12)
            np.testing.assert_allclose(np.abs(phi[np.triu_indices(count,1)]), .4, atol=.15)
            common = dict((row[0],row[1]) for row in by_title['共通性']['rows'])
            np.testing.assert_allclose(np.diag(pattern @ phi @ pattern.T), [common[row[0]] for row in matrix])

    def test_manual_one_factor_and_listwise(self):
        data = self.data(2)
        data.iloc[0,0] = np.nan
        data.iloc[1,1] = np.nan
        result = self.analyze(data, factor_mode='manual', factors=1)
        overview = dict(result['tables'][0]['rows'])
        self.assertEqual(overview['抽出した因子数'], 1)
        self.assertEqual(overview['回転法'], '回転なし（1因子）')
        self.assertEqual(result['n'], 648)
        self.assertEqual(result['excluded'], 2)
        self.assertNotIn('因子間相関', [t['title'] for t in result['tables']])

    def test_zero_and_excess_recommendations(self):
        data = self.data(2)
        for threshold, count in ((np.full(8, 10), 0), (np.zeros(8), 8)):
            with patch.object(efa, 'parallel_analysis', return_value=threshold):
                result = self.analyze(data)
                overview = dict(result['tables'][0]['rows'])
                self.assertEqual(overview['推奨因子数（目安）'], count)
                self.assertEqual(overview['抽出した因子数'], '抽出なし')
                self.assertEqual(len(result['graphs']), 1)
                self.assertNotIn('共通性', [t['title'] for t in result['tables']])

    def test_validation(self):
        data = self.data(2)
        with self.assertRaisesRegex(ValueError, '有効標本数'):
            self.analyze(data.iloc[:8])
        with self.assertRaisesRegex(ValueError, '定数'):
            self.analyze(data.assign(定数=1))
        with self.assertRaisesRegex(ValueError, '特異'):
            self.analyze(data.assign(重複=data.iloc[:,0]))
        with self.assertRaisesRegex(ValueError, '因子数'):
            self.analyze(data, factor_mode='manual', factors=8)

    def test_invalid_fit_keeps_diagnostics(self):
        with patch.object(efa, 'principal_axis', side_effect=ValueError('収束しませんでした')):
            result = self.analyze(self.data(2))
        self.assertTrue(any('収束しません' in note for note in result['warnings']))
        self.assertEqual([t['title'] for t in result['tables']], ['分析結果の概要','平行分析'])

    def test_axis_factoring_reproduces_known_one_factor(self):
        expected = np.array([.82,.76,.69,.59])
        correlation = np.outer(expected, expected)
        np.fill_diagonal(correlation,1)
        initial = 1-1/np.diag(np.linalg.inv(correlation))
        np.testing.assert_allclose(np.abs(efa.principal_axis(correlation,initial,1)[:,0]),expected,atol=1e-6)


outcome = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(EFATests))
if not outcome.wasSuccessful():
    raise RuntimeError('EFA tests failed')

