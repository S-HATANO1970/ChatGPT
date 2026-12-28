import unittest

import numpy as np

import web_core as core


class PCATests(unittest.TestCase):
    def analyze(self, csv, names):
        schema = core.load_csv(csv.encode(), '主成分.csv')['variables']
        core.configure([dict(v, isIdentifier=False) for v in schema])
        return core.analyze(dict(method='pca', predictors=names))

    def test_standardized_pca_and_row_alignment(self):
        result = self.analyze('高さ,幅\n1,40\n2,10\n,50\n3,30\n4,20\n', ['高さ', '幅'])
        self.assertEqual((result['n'], result['excluded']), (4, 1))
        spectrum, loadings, coefficients, scores = result['tables']
        self.assertEqual(coefficients['title'], '主成分係数')
        observed = np.array([[1,40],[2,10],[3,30],[4,20]])
        expected = np.linalg.eigvalsh(np.corrcoef(observed.T))[::-1]
        np.testing.assert_allclose([row[1] for row in spectrum['rows']], expected)
        self.assertAlmostEqual(spectrum['rows'][-1][-1], 100)
        self.assertEqual([row[0] for row in scores['rows']], [2,3,5,6])
        score_values = np.array([row[1:] for row in scores['rows']])
        np.testing.assert_allclose(np.cov(score_values.T), np.diag(expected), atol=1e-12)
        np.testing.assert_allclose(np.corrcoef(observed.T, score_values.T)[:2,2:],
                                   [row[1:] for row in loadings['rows']], atol=1e-12)
        weights = np.array([row[1:] for row in coefficients['rows']])
        standardized = (observed - observed.mean(axis=0)) / observed.std(axis=0, ddof=1)
        np.testing.assert_allclose(standardized @ weights, score_values, atol=1e-12)
        np.testing.assert_allclose(weights.T @ weights, np.eye(2), atol=1e-12)
        np.testing.assert_allclose(weights * np.sqrt(expected),
                                   [row[1:] for row in loadings['rows']], atol=1e-12)
        self.assertEqual(len(result['graphs']), 2)
        self.assertTrue(all(graph['png'].startswith('iVBOR') for graph in result['graphs']))

    def test_rank_deficiency_and_constant(self):
        result = self.analyze('高さ,幅,長さ\n1,10,40\n2,20,80\n', ['高さ', '幅', '長さ'])
        self.assertEqual([row[2] for row in result['tables'][0]['rows']], [100,0,0])
        self.assertEqual(len(result['tables'][3]['columns']), 2)
        self.assertEqual(len(result['graphs']), 1)
        with self.assertRaisesRegex(ValueError, '定数'):
            self.analyze('高さ,幅\n1,10\n2,10\n', ['高さ','幅'])


outcome = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(PCATests))
if not outcome.wasSuccessful():
    raise RuntimeError('PCA tests failed')

