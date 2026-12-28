import unittest

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression, Ridge
from stats_program.ridge_regression_analyzer import RidgeRegressionAnalyzer
from sklearn.model_selection import train_test_split
from sklearn.tree import DecisionTreeRegressor

from stats_program.analysis_output import AnalysisOutput
from stats_program.decision_tree_regressor_analyzer import DecisionTreeRegressorAnalyzer
from stats_program.linear_regression_ML_analyzer import LinearRegressionMLAnalyzer
from stats_program.random_forest_regressor_analyzer import RandomForestRegressorAnalyzer
from stats_program.statistical_dataset import StatisticalDataset


class MLRegressionAnalyzerTests(unittest.TestCase):
    def test_models_match_training_only_reference(self):
        rng = np.random.default_rng(17)
        x = rng.uniform(2, 8, 40)
        data = pd.DataFrame({'x': x, 'g': np.tile(['A', 'B'], 20),
                             'y': 2 + x**2 + (np.arange(40) % 2) + rng.normal(size=40)})
        train, test = train_test_split(data.index, test_size=.25, random_state=18)
        data.loc[test[0], 'g'] = 'test only'
        dataset = StatisticalDataset(data, y='y', x=['x', 'g'])
        numeric = np.column_stack([x, x**2])
        scaled = (numeric - numeric[train].mean(axis=0)) / numeric[train].std(axis=0)
        design = np.column_stack([scaled, data.g.eq('A'), data.g.eq('B')])
        examples = [
            (LinearRegressionMLAnalyzer, {}, LinearRegression()),
            (RidgeRegressionAnalyzer, {}, Ridge()),
            (DecisionTreeRegressorAnalyzer, {'max_depth': 3}, DecisionTreeRegressor(max_depth=3, random_state=18)),
            (RandomForestRegressorAnalyzer, {'n_estimators': 12, 'max_depth': 4, 'max_features': 1.0},
             RandomForestRegressor(n_estimators=12, max_depth=4, max_features=1.0, random_state=18)),
        ]
        for analyzer_class, params, expected_model in examples:
            with self.subTest(model=analyzer_class.__name__):
                analyzer = analyzer_class(dataset, test_size=.25, random_state=18)
                output = analyzer.analyze(standardize=True, degrees={'x': 2}, **params)
                self.assertIsInstance(output, AnalysisOutput)
                results = output.results
                reference = expected_model.fit(design[train], data.y[train])
                expected = reference.predict(design[test])
                test_results = results['test_results']
                self.assertEqual(test_results.index.tolist(), test.tolist())
                self.assertEqual(results['training_design'].columns.tolist(), ['x', 'x^2', 'g_A', 'g_B'])
                np.testing.assert_allclose(results['training_design'], design[train], atol=1e-12)
                np.testing.assert_allclose(test_results['predicted'], expected, atol=1e-10)
                error = data.y[test] - expected
                np.testing.assert_allclose(test_results['residual'], error, atol=1e-10)
                self.assertAlmostEqual(results['metrics'].loc['test', 'RMSE'], np.sqrt((error**2).mean()))
                self.assertAlmostEqual(results['metrics'].loc['test', 'MAE'], error.abs().mean())
                self.assertEqual(results['diagnostics']['unseen_test_categories'], ['g'])
                np.testing.assert_allclose(results['pipeline'].predict(data.loc[test[:2], ['x', 'g']]), expected[:2])

    def test_visualizers_use_the_fitted_analysis(self):
        import matplotlib.pyplot as plt
        from stats_program.regressor_manager import RegressorManager

        plt.switch_backend('Agg')
        x = np.arange(20.)
        data = StatisticalDataset(pd.DataFrame({'x': x, 'z': x % 3, 'y': 2*x + x % 4}), y='y')
        for method, name, plot_count in [('l', 'LinearRegression', 4), ('d', 'DecisionTree', 4), ('r', 'RandomForest', 3)]:
            with self.subTest(method=method):
                manager = RegressorManager(data, method=method)
                manager.set_analyze(test_size=.25, random_state=3, max_depth=3, n_estimators=10)
                figures = manager.visualizer.visualize(single_figure=False).graph_dict
                try:
                    self.assertEqual(len(figures), plot_count)
                    actual_plot = figures['Predicted Values vs Actual Values'].axes[0]
                    expected = manager.analysis_output.results['test_results'][['observed', 'predicted']]
                    np.testing.assert_allclose(actual_plot.collections[0].get_offsets(), expected)
                    combined = manager.visualizer.visualize().graph_dict
                    self.assertEqual(list(combined), [name])
                    plt.close(combined[name])
                finally:
                    for figure in figures.values():
                        plt.close(figure)


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(MLRegressionAnalyzerTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
