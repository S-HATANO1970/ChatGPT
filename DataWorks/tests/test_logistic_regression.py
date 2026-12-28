import unittest

import numpy as np
import pandas as pd
from scipy.special import expit
from statsmodels.formula.api import logit

from stats_program.base_visualizer import BaseVisualizer
from stats_program.logistic_regression_analyzer import LogisticRegressionAnalyzer
from stats_program.logistic_regression_visualizer import LogisticRegressionVisualizer
from stats_program.statistical_dataset import StatisticalDataset


class LogisticRegressionTests(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(54)
        x = rng.normal(4, 1, 160)
        g = pd.Categorical(np.tile(['C', 'A', 'B', 'A'], 40), categories=['B', 'C', 'A'])
        y = rng.binomial(1, expit(-0.3 + 0.8 * (x - 4) + 0.6 * (g == 'C')))
        event = pd.Categorical(np.where(y, 'yes', 'no'), categories=['no', 'yes', 'unused'])
        self.data = pd.DataFrame({'x': x, 'g': g, 'event': event, 'y': y})

    def test_shared_design_coefficients_and_predictions(self):
        data = self.data.copy()
        data.loc[0, 'x'] = np.inf
        data.loc[1, 'event'] = None
        analyzer = LogisticRegressionAnalyzer(
            StatisticalDataset(data, y='event', x=['x', 'g']),
            center_numeric=True, degrees={'x': 2}, interactions=[['x', 'g']],
        )
        result = analyzer.analyze().results
        clean = data.iloc[2:].copy()
        center = clean.x.mean()
        clean['xc'] = clean.x - center
        reference = logit('y ~ xc * C(g) + I(xc**2)', clean).fit(disp=False)
        self.assertEqual(result['classes'], ('no', 'yes'))
        self.assertEqual(result['observed'].index.tolist(), clean.index.tolist())
        np.testing.assert_allclose(result['observed'], clean['y'])
        np.testing.assert_allclose(result['fitted_values'], reference.predict())
        np.testing.assert_allclose(result['residuals'], reference.resid_dev)
        coefficients = result['coefficients']
        names = ['Intercept', 'xc', 'C(g)[T.C]', 'C(g)[T.A]', 'xc:C(g)[T.C]', 'xc:C(g)[T.A]', 'I(xc ** 2)']
        np.testing.assert_allclose(coefficients['b'], reference.params[names])
        np.testing.assert_allclose(coefficients['SE'], reference.bse[names])
        np.testing.assert_allclose(coefficients['odds_ratio'], np.exp(reference.params[names]))
        np.testing.assert_allclose(coefficients[['odds_ratio_ci_lower', 'odds_ratio_ci_upper']],
                                   np.exp(reference.conf_int().loc[names]))
        self.assertAlmostEqual(result['likelihood_ratio_test']['chi2'], reference.llr)
        joint_test = reference.wald_test('xc:C(g)[T.C] = xc:C(g)[T.A] = 0', scalar=True)
        self.assertAlmostEqual(result['interaction_tests'][0]['chi2'], joint_test.statistic)

        new = pd.DataFrame({'x': [3.0, 4.2], 'g': ['B', 'C']}, index=['first', 'second'])
        prediction = result['model'].predict(new)
        expected = reference.get_prediction(new.assign(xc=new.x - center)).summary_frame()
        self.assertEqual(prediction.index.tolist(), new.index.tolist())
        self.assertEqual(prediction.columns.tolist(), ['mean', 'mean_se', 'mean_ci_lower', 'mean_ci_upper'])
        np.testing.assert_allclose(prediction, expected)
        with self.assertRaisesRegex(ValueError, 'カテゴリ'):
            result['model'].predict(new.assign(g='unknown'))

    def test_rejects_nonbinary_and_separated_response(self):
        for y, message in [
            ([0, 1, 2, 0, 1, 2], '2種類'),
            ([0, 0, 0, 0, 0, 0], '2種類'),
            ([0, 0, 0, 0, 1, 1], '分離'),
            ([0, 0, 1, 0, 1, 1], '分離'),
        ]:
            x = [-2, -1, 0, 0, 1, 2]
            analyzer = LogisticRegressionAnalyzer(StatisticalDataset(pd.DataFrame({'x': x, 'y': y}), y='y'))
            with self.subTest(y=y), self.assertRaisesRegex(ValueError, message):
                analyzer.analyze()

    def test_visualizer_formats_and_probability_curve(self):
        analyzer = LogisticRegressionAnalyzer(StatisticalDataset(self.data, y='event', x='x'))
        visualizer = LogisticRegressionVisualizer(analyzer)
        self.addCleanup(visualizer.close)
        with self.assertRaises(BaseVisualizer.NotAnalyzedError):
            visualizer.visualize()
        analyzer.analyze()
        out = visualizer.visualize(single_figure=False)
        self.assertEqual(list(out.graph_dict),
                         ['Predicted probability', 'Correlation', 'Residuals', 'Standardized coefficients'])
        axis = out.graph_dict['Predicted probability'].axes[0]
        grid, probabilities = axis.lines[0].get_data()
        expected = analyzer.results['model'].predict(pd.DataFrame({'x': grid}))
        np.testing.assert_allclose(probabilities, expected['mean'])
        self.assertEqual(axis.get_ylabel(), 'P(event = yes)')
        self.assertEqual(list(visualizer.visualize().graph_dict), ['LogisticRegression'])

        multi = LogisticRegressionAnalyzer(StatisticalDataset(self.data, y='event', x=['x', 'g']))
        multi.analyze()
        plots = list(LogisticRegressionVisualizer(multi).individual_plots())
        self.assertEqual([title for title, _ in plots],
                         ['Correlation', 'Residuals', 'Standardized coefficients', 'PCA of predictors'])
        pca = plots[-1][1]()
        self.addCleanup(pca.close)
        np.testing.assert_allclose(pca.graph_dict['PCA of predictors'].axes[0].collections[0].get_offsets(),
                                   multi.predictor_pca_scores())


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(LogisticRegressionTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
