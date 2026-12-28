import unittest

import numpy as np
import pandas as pd
from scipy.stats import t
from statsmodels.formula.api import ols

from stats_program.analysis_output import AnalysisOutput
from stats_program.ols_analyzer import OLSAnalyzer
from stats_program.statistical_dataset import StatisticalDataset


class OLSAnalyzerTests(unittest.TestCase):
    def test_simple_regression_and_prediction_interval(self):
        data = pd.DataFrame({'x': [-2, -1, 0, 1, 2], 'y': [-2, 0, 6, 8, 13]})
        output = OLSAnalyzer(StatisticalDataset(data, y='y', x='x')).analyze()
        self.assertIsInstance(output, AnalysisOutput)
        result = output.results
        x, y = data.x, data.y
        slope = (x * y).sum() / (x**2).sum()
        intercept = y.mean()
        residuals = y - (intercept + slope*x)
        sigma = np.sqrt((residuals**2).sum() / 3)
        np.testing.assert_allclose(result['coefficients']['b'], [intercept, slope])
        np.testing.assert_allclose(result['coefficients']['SE'], sigma / np.sqrt([len(x), (x**2).sum()]))
        np.testing.assert_allclose(result['residuals'], residuals, atol=1e-12)
        self.assertAlmostEqual(result['coefficients'].loc['x', 'VIF'], 1)
        self.assertAlmostEqual(result['summary']['residual_standard_error'], sigma)
        self.assertAlmostEqual(result['anova'].loc['residual', 'sum_sq'], (residuals**2).sum())
        self.assertAlmostEqual(result['anova'].loc['regression', 'f'], result['coefficients'].loc['x', 't']**2)

        new = pd.DataFrame({'x': [-1.5, 1.25]}, index=['first', 'second'])
        predicted = result['model'].predict(new)
        mean = intercept + slope*new.x
        half_width = t.ppf(.975, 3) * sigma * np.sqrt(1 + 1/len(x) + new.x**2/(x**2).sum())
        self.assertEqual(predicted.index.tolist(), new.index.tolist())
        np.testing.assert_allclose(predicted['mean'], mean)
        np.testing.assert_allclose(predicted['obs_ci_lower'], mean - half_width)
        np.testing.assert_allclose(predicted['obs_ci_upper'], mean + half_width)

    def test_multiple_regression_and_vif(self):
        rng = np.random.default_rng(126)
        x, noise, error = rng.normal(size=(3, 80))
        z = x + noise/5
        data = pd.DataFrame({'x': x, 'z': z, 'y': 4 + x - 3*z + error})
        result = OLSAnalyzer(StatisticalDataset(data, y='y', x=['x', 'z'])).analyze().results
        reference = ols('y ~ x + z', data).fit()
        for column, expected in [('b', reference.params), ('SE', reference.bse), ('p', reference.pvalues)]:
            np.testing.assert_allclose(result['coefficients'][column], expected, rtol=1e-10, atol=1e-12)
        self.assertAlmostEqual(result['summary']['r_squared'], reference.rsquared)
        self.assertAlmostEqual(result['summary']['adjusted_r_squared'], reference.rsquared_adj)
        expected_vif = 1 / (1 - np.corrcoef(x, z)[0, 1]**2)
        self.assertGreater(expected_vif, 10)
        np.testing.assert_allclose(result['coefficients'].loc[['x', 'z'], 'VIF'], expected_vif)
        self.assertEqual(result['high_vif'].index.tolist(), ['x', 'z'])

    def test_centered_polynomial_and_category_interactions(self):
        rng = np.random.default_rng(87)
        x = rng.uniform(4, 10, 60)
        g = pd.Categorical(np.tile(['A', 'C', 'B'], 20), categories=['B', 'C', 'A'])
        y = 2 + x + .3*x**2 + .05*x**3 + (g == 'C')*x + rng.normal(0, .4, 60)
        data = pd.DataFrame(dict(x=x, g=g, y=y))
        data.loc[0, 'x'] = np.inf
        data.loc[1, 'y'] = np.nan
        result = OLSAnalyzer(StatisticalDataset(data, y='y', x=['x', 'g']),
                             center_numeric=True, degrees={'x': 3}, interactions=[['g', 'x']]).analyze().results
        model = result['model']
        clean = data.iloc[2:].copy()
        center = clean.x.mean()
        clean['xc'] = clean.x - center
        reference = ols('y ~ xc * C(g) + I(xc**2) + I(xc**3)', clean).fit()
        self.assertEqual(list(model.design.category_levels['g']), ['B', 'C', 'A'])
        self.assertAlmostEqual(model.design.centers['x'], center)
        self.assertEqual(model.columns, ['x', 'g_C', 'g_A', '(x) × (g_C)', '(x) × (g_A)', '(x)²', '(x)³'])
        np.testing.assert_allclose(result['fitted_values'], reference.fittedvalues, atol=1e-11)
        np.testing.assert_allclose(result['residuals'], reference.resid, atol=1e-11)
        self.assertEqual(result['fitted_values'].index.tolist(), clean.index.tolist())
        reduced = ols('y ~ xc + C(g) + I(xc**2) + I(xc**3)', clean).fit()
        expected_f, expected_p, _ = reference.compare_f_test(reduced)
        test = result['interaction_tests'][0]
        self.assertEqual(test['variables'], ['x', 'g'])
        self.assertEqual(test['df_num'], 2)
        self.assertAlmostEqual(test['f'], expected_f, places=9)
        np.testing.assert_allclose(test['p'], expected_p, rtol=1e-10)
        new = pd.DataFrame({'x': [8., 6.], 'g': ['C', 'B']})
        expected = reference.get_prediction(new.assign(xc=new.x - center)).summary_frame()
        np.testing.assert_allclose(model.predict(new), expected, rtol=1e-10, atol=1e-12)
        with self.assertRaisesRegex(ValueError, 'カテゴリ'):
            model.predict(new.assign(g='unknown'))

    def test_numeric_codes_can_be_explicit_categories(self):
        data = pd.DataFrame({'g': [30, 10, 20, 30, 10, 20], 'y': [9., 0., 4., 11., 2., 6.]})
        result = OLSAnalyzer(StatisticalDataset(data, y='y', x='g'), categorical=['g']).analyze().results
        self.assertEqual(result['model'].columns, ['g_20', 'g_30'])
        np.testing.assert_allclose(result['coefficients']['b'], [1., 4., 9.])
        np.testing.assert_allclose(result['model'].predict(pd.DataFrame({'g': [10, 30]}))['mean'], [1., 10.])

    def test_rejects_invalid_designs_without_web_validation(self):
        data = pd.DataFrame({'x': np.arange(5.), 'y': [0., 1., 2., 4., 5.]})
        for frame, predictors, error in [
            (data.assign(z=2*data.x), ['x', 'z'], '完全な線形従属'),
            (data.assign(z=1.), ['x', 'z'], '一定の説明変数'),
            (data.assign(y=1.), ['x'], '目的変数の値が一定'),
            (data.iloc[:2], ['x'], 'データが不足'),
        ]:
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                OLSAnalyzer(StatisticalDataset(frame, y='y', x=predictors)).analyze()


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(OLSAnalyzerTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
