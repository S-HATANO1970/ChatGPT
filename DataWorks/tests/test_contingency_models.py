import unittest
from unittest.mock import patch
from io import BytesIO
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from stats_program.loglinear_visualizer import LogLinearVisualizer
from stats_program.rc_association_visualizer import RCAssociationVisualizer
import numpy as np
import pandas as pd
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.loglinear_analyzer import LogLinearAnalyzer
from stats_program.rc_association_analyzer import RCAssociationAnalyzer


def records(a):
    data = pd.DataFrame(np.repeat(np.indices(a.shape).reshape(a.ndim, -1).T,
                                  a.ravel(), axis=0), columns=list('ABC'[:a.ndim]))
    return StatisticalDataset(data, y='B', x=['A'] if a.ndim == 2 else ['A', 'C'])


class ContingencyTests(unittest.TestCase):
    def setUp(self):
        self.n = np.array([[31,12,7,4],[10,26,13,8],[6,9,24,12],[4,8,11,30]])
        self.data = records(self.n)

    def test_linear(self):
        out = LogLinearAnalyzer(self.data, ['independence','linear_by_linear','saturated'],
                                residual_adjustment='holm').analyze().results
        # R glm(Freq ~ A + B + I(as.numeric(A)*as.numeric(B)), family=poisson)
        self.assertAlmostEqual(out['linear_by_linear']['goodness_of_fit']['G2'], 17.8407343765)
        self.assertEqual(len(out['model_tests']), 3)
        self.assertEqual(out['saturated']['goodness_of_fit']['df'], 0)
        np.testing.assert_allclose(out['independence']['expected_counts'],
                                   np.outer(self.n.sum(1), self.n.sum(0))/self.n.sum())
        raw = LogLinearAnalyzer(self.data, 'independence').analyze().results['independence']
        self.assertAlmostEqual(out['independence']['residual_p_value'].to_numpy().min(),
                               raw['residual_p_value'].to_numpy().min()*16, places=12)

    def test_three(self):
        a = np.array([12,4,5,14,7,10,8,19]).reshape((2,2,2), order='F')
        out = LogLinearAnalyzer(records(a), ['[AC][BC]', '[AB][AC][BC]', '[ABC]']).analyze().results
        # MASS::loglm(~1*2+1*3+2*3, a)
        self.assertAlmostEqual(out['[AB][AC][BC]']['goodness_of_fit']['G2'], 2.65379009858)
        for k in range(2):
            b = a[:,:,k]
            np.testing.assert_allclose(out['[AC][BC]']['expected_counts'].loc[k],
                                       np.outer(b.sum(1), b.sum(0))/b.sum())

    def test_rc(self):
        out = RCAssociationAnalyzer(self.data, [1,2]).analyze().results
        # Independent R optim(BFGS), corner constraints, best of eight starts.
        for d, expected in [(1,16.5701083838), (2,6.03219883132)]:
            fit = out[f'rc{d}']
            self.assertEqual(len(fit['trials']), 8)
            self.assertEqual(fit['trials'].selected.sum(), 1)
            if d == 2:
                self.assertEqual(fit['trials'].origin.iloc[0], 'RC(1)推定値')
            self.assertAlmostEqual(fit['goodness_of_fit']['G2'], expected, places=6)
            self.assertEqual(fit['goodness_of_fit']['df'], (3-d)**2)
            mu = fit['expected_counts'].to_numpy()
            for axis in (0,1):
                np.testing.assert_allclose(mu.sum(axis), self.n.sum(axis), rtol=1e-6)
            for key in ['row_scores','column_scores']:
                u = fit[key].to_numpy()
                np.testing.assert_allclose(u.T @ u, np.eye(d), atol=1e-10)
                np.testing.assert_allclose(u.mean(0), 0, atol=1e-10)

    def test_independent_rc(self):
        fit = RCAssociationAnalyzer(records(np.full((3, 4), 8)), 1).analyze().results['rc1']
        self.assertTrue(np.isnan(fit['goodness_of_fit']['p_value']))
        np.testing.assert_allclose(fit['row_scores'].mean(), 0, atol=1e-12)
        np.testing.assert_allclose(fit['expected_counts'], 8)

    def test_partial_rc(self):
        from stats_program.rc_optimizer import fit_rc
        def limited(n, rank, **options):
            if rank == 2:
                options['max_iter'] = 1
            return fit_rc(n, rank, **options)
        analyzer = RCAssociationAnalyzer(self.data, [1, 2])
        with patch('stats_program.rc_association_analyzer.fit_rc', side_effect=limited):
            out = analyzer.analyze().results
        self.assertTrue(out['rc1']['converged'])
        self.assertFalse(out['rc2']['converged'])
        self.assertTrue(np.isnan(out['model_comparison'].loc['rc2','AIC']))
        names = dict(RCAssociationVisualizer(analyzer).individual_plots())
        self.assertIn('rc1 - Axis 1 scores', names)
        self.assertFalse(any('rc2' in k for k in names))

    def test_sparse_diagnostics(self):
        out = LogLinearAnalyzer(records(np.array([[2,0],[0,8]]))).analyze().results
        stats = out['table_diagnostics']
        self.assertEqual(stats['最小周辺度数'], 2)
        self.assertEqual(stats['度数0の割合（%）'], 50)
        self.assertEqual(stats['期待度数5未満のセル数'], 3)

    def test_loglinear_plots(self):
        analyzer = LogLinearAnalyzer(self.data, ['independence', 'linear_by_linear'])
        vis = LogLinearVisualizer(analyzer, details=True)
        with self.assertRaises(vis.NotAnalyzedError):
            vis.visualize()
        analyzer.analyze()
        figures = vis.visualize(single_figure=False).graph_dict
        try:
            for title, fig in figures.items():
                self.assertEqual(title, fig.axes[0].get_title())
                fig.savefig(BytesIO(), format='png', dpi=45)
            for kind in ['Pearson residuals', 'Adjusted residuals']:
                images = [f.axes[0].images[0] for k, f in figures.items() if k.endswith(kind)]
                self.assertEqual(len(images), 2)
                self.assertEqual(images[0].get_clim(), images[1].get_clim())
                self.assertEqual(images[0].norm(0), .5)
            self.assertIn('Observed - Local odds ratios', figures)
        finally:
            vis.close()

    def test_rc_plots(self):
        analyzer = RCAssociationAnalyzer(self.data, [1, 2])
        results = analyzer.analyze().results
        vis = RCAssociationVisualizer(analyzer)
        try:
            fig, = vis.visualize().graph_dict.values()
            fig.savefig(BytesIO(), format='png', dpi=45)
            axes = {ax.get_title(): ax for ax in fig.axes}
            self.assertIn('rc1 - Axis 1 scores', axes)
            for points, name in zip(axes['rc2 - Category map'].collections, ['row_scores','column_scores']):
                np.testing.assert_allclose(points.get_offsets(), results['rc2'][name])
        finally:
            vis.close()

    def test_layer_plots(self):
        analyzer = LogLinearAnalyzer(records(np.stack([self.n, self.n.T], axis=2)),
                                     ['[AC][BC]', '[ABC]'])
        analyzer.analyze()
        vis = LogLinearVisualizer(analyzer, models='[AC][BC]', report_style=True)
        before = plt.get_fignums()
        plots = dict(vis.individual_plots())
        self.assertEqual(len(plots), 7)
        output = plots['Observed counts - layer 2']()
        try:
            fig, = output.graph_dict.values()
            np.testing.assert_array_equal(fig.axes[0].images[0].get_array(), self.n.T)
        finally:
            output.close()
        self.assertEqual(before, plt.get_fignums())

    def test_invalid(self):
        with self.assertRaises(ValueError):
            RCAssociationAnalyzer(self.data, 3)
        analyzer = RCAssociationAnalyzer(self.data, max_iter=1)
        failed = analyzer.analyze().results['rc1']
        self.assertFalse(failed['converged'])
        self.assertIsNone(failed['iterations'])
        self.assertIsNone(failed['objective_spread'])
        self.assertTrue((failed['trials'].reason == '反復上限').all())
        self.assertTrue(failed['trials'].likelihood_change.notna().all())
        self.assertFalse(list(RCAssociationVisualizer(analyzer).individual_plots()))
        with self.assertRaises(ValueError):
            LogLinearAnalyzer(self.data, '[AC][BC]').analyze()


if __name__ == '__main__':
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(ContingencyTests)
    if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
        raise RuntimeError('Contingency tests failed')
