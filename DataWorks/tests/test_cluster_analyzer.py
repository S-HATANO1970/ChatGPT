import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_samples

from stats_program.analysis_output import AnalysisOutput
from stats_program.cluster_analyzer import ClusterAnalyzer
from stats_program.cluster_manager import ClusterManager
from stats_program.statistical_dataset import StatisticalDataset


class ClusterAnalyzerTests(unittest.TestCase):
    def setUp(self):
        self.data = pd.DataFrame({'x': [0., 1., np.inf, 2., 8., 9., 11., np.nan],
                                  'group': ['A', 'A', 'B', 'A', 'B', 'B', 'B', 'A']})
        self.dataset = StatisticalDataset(self.data)

    def test_full_results_match_standardized_reference(self):
        output = ClusterAnalyzer(self.dataset, 2, random_state=17).analyze()
        self.assertIsInstance(output, AnalysisOutput)
        results = output.results
        retained = self.data.iloc[[0, 1, 3, 4, 5, 6]]
        x = np.column_stack([retained.x, retained.group.eq('A'), retained.group.eq('B')])
        scaled = (x - x.mean(axis=0)) / x.std(axis=0)
        model = KMeans(n_clusters=2, random_state=17, n_init=10).fit(scaled)
        np.testing.assert_allclose(results['standardized_data'], scaled)
        np.testing.assert_array_equal(results['model'].labels_, model.labels_)
        np.testing.assert_allclose(results['Cluster Centers'], model.cluster_centers_)
        np.testing.assert_array_equal(results['Cluster Sizes']['Size'], np.bincount(model.labels_))
        scores = silhouette_samples(scaled, model.labels_)
        np.testing.assert_allclose(results['Silhouette Samples'].iloc[:, 0], scores)
        self.assertAlmostEqual(results['Silhouette Score'].iat[0, 0], scores.mean())
        self.assertEqual(results['Silhouette Samples'].index.tolist(), retained.index.tolist())

    def test_elbow_uses_same_sample_and_visualizer_does_not_refit(self):
        import matplotlib.pyplot as plt

        plt.switch_backend('Agg')
        manager = ClusterManager(self.dataset, random_state=11)
        with patch('stats_program.cluster_analyzer.MAX_SILHOUETTE_ROWS', 4):
            manager.set_analyze(n_clusters=2)
        result = manager.analysis_output.results
        indices = result['sample_indices']
        self.assertEqual(result['silhouette'], {'sampled': True, 'sample_size': 4, 'seed': 11})
        scores = result['Silhouette Samples'].iloc[:, 0].to_numpy()
        np.testing.assert_array_equal(np.flatnonzero(np.isfinite(scores)), indices)
        sample = result['standardized_data'].to_numpy()[indices]
        expected = [KMeans(n_clusters=k, random_state=11, n_init=10).fit(sample).inertia_ for k in range(1, 5)]
        np.testing.assert_allclose(result['elbow']['inertia'], expected)
        with patch('sklearn.cluster.KMeans.fit', side_effect=AssertionError('the visualizer must use fitted results')):
            figures = manager.visualizer.visualize(single_figure=False).graph_dict
        try:
            self.assertEqual(list(figures), ['K-means clusters (PCA)', 'Elbow method', 'Silhouette distribution'])
            np.testing.assert_allclose(figures['Elbow method'].axes[0].lines[0].get_ydata(), expected)
        finally:
            for figure in figures.values():
                plt.close(figure)

    def test_rejects_constant_data_and_too_few_distinct_points(self):
        for values, k, message in [([1, 1, 1, 1], 2, '変化のある変数'), ([0, 0, 1, 1], 3, '異なるデータ点')]:
            with self.subTest(values=values), self.assertRaisesRegex(ValueError, message):
                ClusterAnalyzer(StatisticalDataset(pd.DataFrame({'x': values})), k).analyze()


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ClusterAnalyzerTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise SystemExit(1)
