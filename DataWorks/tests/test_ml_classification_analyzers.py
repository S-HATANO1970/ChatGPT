import unittest

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier

from stats_program.analysis_output import AnalysisOutput
from stats_program.base_classifier_analyzer import predict_classes
from stats_program.decision_tree_classifier_analyzer import DecisionTreeClassifierAnalyzer
from stats_program.logistic_regression_classifier_analyzer import LogisticRegressionClassifierAnalyzer
from stats_program.random_forest_classifier_analyzer import RandomForestClassifierAnalyzer
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.svm_classifier_analyzer import SVMClassifierAnalyzer


class MLClassificationAnalyzerTests(unittest.TestCase):
    def test_ordered_analytic_gradient_and_fit(self):
        from statsmodels.miscmodels.ordinal_model import OrderedModel
        from stats_program.ordinal_classifier_analyzer import OrderedClassifier
        rng = np.random.default_rng(37)
        X = rng.normal(size=(160, 4))
        latent = X[:, 0] * .6 + rng.normal(size=len(X))
        for link in ('logit', 'probit'):
            for cuts in ([0], [-1, -.2, .3, 1]):
                with self.subTest(link=link, cuts=cuts):
                    y = np.digitize(latent, cuts)
                    clf = OrderedClassifier(link=link).fit(X, y)
                    xx = X[:, clf.keep_]
                    ref = OrderedModel(y, xx, distr=link)
                    p = ref.start_params + rng.normal(scale=.15, size=len(ref.start_params))
                    steps = np.eye(len(p)) * 1e-5
                    numeric = [(ref.loglike(p+d)-ref.loglike(p-d))/2e-5 for d in steps]
                    np.testing.assert_allclose(clf.fit_.model.score(p), numeric, atol=1e-6)
                    old = ref.fit(method='bfgs', disp=False, maxiter=300)
                    np.testing.assert_allclose(clf.fit_.params, old.params, atol=1e-5)
                    np.testing.assert_allclose(clf.fit_.llf, old.llf, atol=1e-7, rtol=0)
                    np.testing.assert_allclose(clf.predict_proba(X), old.predict(xx), atol=1e-5)

    def test_four_models_match_stratified_training_only_reference(self):
        rng = np.random.default_rng(73)
        target = np.tile(['低', '中', '高'], 20)
        x = rng.normal(loc=np.tile([1., 3., 5.], 20))
        data = pd.DataFrame({'x': x, 'g': np.tile(['A', 'B'], 30), 'y': target})
        train, test = train_test_split(data.index, test_size=.25, random_state=21, stratify=target)
        data.loc[test[0], 'g'] = 'test only'
        dataset = StatisticalDataset(data, y='y', x=['x', 'g'])
        numeric = np.column_stack([x, x**2])
        scaled = (numeric - numeric[train].mean(axis=0)) / numeric[train].std(axis=0)
        design = np.column_stack([scaled, data.g.eq('A'), data.g.eq('B')])
        examples = [
            (LogisticRegressionClassifierAnalyzer, {}, LogisticRegression(max_iter=2000, random_state=21)),
            (DecisionTreeClassifierAnalyzer, {'max_depth': 3}, DecisionTreeClassifier(max_depth=3, random_state=21)),
            (RandomForestClassifierAnalyzer, {'n_estimators': 12, 'max_depth': 3, 'max_features': 1.0},
             RandomForestClassifier(n_estimators=12, max_depth=3, max_features=1.0, random_state=21)),
            (SVMClassifierAnalyzer, {}, SVC(probability=True, random_state=21)),
        ]
        for analyzer_class, options, reference in examples:
            with self.subTest(model=analyzer_class.__name__):
                analyzer = analyzer_class(dataset, test_size=.25, random_state=21, **options)
                output = analyzer.analyze(degrees={'x': 2})
                self.assertIsInstance(output, AnalysisOutput)
                results = output.results
                reference.fit(design[train], target[train])
                expected = reference.predict(design[test])
                test_results = results['test_results']
                self.assertEqual(test_results.index.tolist(), test.tolist())
                self.assertEqual(results['training_design'].columns.tolist(), ['x', 'x^2', 'g_A', 'g_B'])
                np.testing.assert_allclose(results['training_design'], design[train], atol=1e-12)
                np.testing.assert_array_equal(test_results['predicted'], expected)
                self.assertEqual(results['unseen_test_categories'], ['g'])
                self.assertAlmostEqual(results['accuracy']['test'], np.mean(target[test] == expected))
                expected_cm = pd.crosstab(target[test], expected).reindex(index=reference.classes_, columns=reference.classes_, fill_value=0)
                np.testing.assert_array_equal(results['Confusion Matrix'], expected_cm)
                self.assertEqual(results['Confusion Matrix'].columns.tolist(), reference.classes_.tolist())
                labels, probabilities = predict_classes(results['pipeline'], data.loc[test[:3], ['x', 'g']])
                np.testing.assert_array_equal(labels, expected[:3])
                np.testing.assert_allclose(probabilities, reference.predict_proba(design[test[:3]]), atol=1e-10)
                np.testing.assert_allclose(probabilities.sum(axis=1), 1)

    def test_rejects_a_class_with_only_one_observation(self):
        data = pd.DataFrame({'x': range(10), 'y': ['A']*9 + ['B']})
        analyzer = LogisticRegressionClassifierAnalyzer(StatisticalDataset(data, y='y'))
        with self.assertRaisesRegex(ValueError, '層化分割'):
            analyzer.analyze()

    def test_visualizers_use_fitted_results_and_leave_prediction_intact(self):
        import matplotlib.pyplot as plt
        from stats_program.classifier_manager import ClassifierManager

        plt.switch_backend('Agg')
        x = np.arange(36.)
        data = pd.DataFrame({'x': x, 'z': x % 4, 'y': np.repeat(['左', '右'], 18)})
        dataset = StatisticalDataset(data, y='y')
        for method, count in [('l', 3), ('d', 3), ('r', 3), ('s', 2)]:
            with self.subTest(method=method):
                manager = ClassifierManager(dataset, method=method)
                manager.set_analyze(test_size=.25, random_state=3, max_depth=3, n_estimators=10)
                results = manager.analysis_output.results
                pipeline = results['pipeline']
                before = pipeline.predict(data[['x', 'z']])
                manager.visualizer.mesh_resolution = .1
                figures = manager.visualizer.visualize(single_figure=False).graph_dict
                try:
                    self.assertEqual(len(figures), count)
                    self.assertIn('Decision Boundary with PCA (2D)', figures)
                    self.assertEqual([tick.get_text() for tick in figures['Confusion Matrix'].axes[0].get_xticklabels()],
                                     list(pipeline.classes_))
                    np.testing.assert_array_equal(pipeline.predict(data[['x', 'z']]), before)
                finally:
                    for figure in figures.values():
                        plt.close(figure)


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(MLClassificationAnalyzerTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
