import matplotlib
matplotlib.use('Agg')
import numpy as np
import pandas as pd
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.cfa_analyzer import CFAAnalyzer
from stats_program.cfa_visualizer import CFAVisualizer

rng = np.random.default_rng(42)
latent = rng.multivariate_normal([0,0], [[1,.5],[.5,1]], 3000)
x = pd.DataFrame(latent.repeat(3, axis=1)*.8 + rng.normal(size=(3000,6))*.6,
                 columns=list('abcdef'))
x.b *= -1
a = CFAAnalyzer(StatisticalDataset(x, x=list(x)))
groups = ['F1']*3 + ['F2']*3
r = a.analyze(assignments=groups).results
assert abs(r['因子間相関'].iloc[0,1]-.5)<.06
assert np.allclose(r['標準化推定値']['因子負荷量'], [.8,-.8,.8,.8,.8,.8], atol=.05)
assert r['モデル適合度'].iloc[0]['自由度']==8
v = CFAVisualizer(a)
from matplotlib.patches import FancyArrowPatch
def check_paths(visualizer, factors):
    title, create = next(visualizer.individual_plots())
    assert 'パス図' in title
    fig, = create().graph_dict.values()
    ax = fig.axes[0]
    arrows = [p for p in ax.patches if isinstance(p, FancyArrowPatch)]
    results = visualizer.analysis.results
    phi = results['因子間相関']
    values = list(results['標準化推定値']['因子負荷量'])
    values.extend(phi.iloc[i,j] for j in range(factors) for i in range(j))
    estimates = results['標準化推定値']
    r2_x = next(t.get_position()[0] for t in ax.texts if t.get_text() == '決定係数（R²）')
    assert len(arrows) == len(values) + len(estimates)
    for i, item in estimates.iterrows():
        y = next(t.get_position()[1] for t in ax.texts if t.get_text() == item['変数'])
        row = [t.get_text() for t in ax.texts if t.get_position()[1] == y]
        assert f'e{i+1}' in row
        assert next(t.get_text() for t in ax.texts if t.get_position() == (r2_x, y)) == f"{item['R²']:.3f}"
        assert f"{item['誤差分散']:.3f}" in row
        assert np.isclose(item['誤差分散'], 1-item['R²'])
    assert all(f'{v:.3f}' in [t.get_text() for t in ax.texts] for v in values)
    import matplotlib.pyplot as plt
    plt.close(fig)

check_paths(v, 2)
v.visualize()
v.close()
assert a.analyze(assignments=groups, correlated=False).results['モデル適合度'].iloc[0]['χ²'] > 100
check_paths(v, 2)
try:
    a.analyze(assignments=['A']*4+['B']*2)
    assert False
except ValueError:
    pass
import web_core as core
core.load_csv(x.to_csv(index=False).encode(), 'cfa.csv')
out = core.analyze(dict(method='cfa', predictors=list(x), assignments=groups))
assert len(out['tables']) == 4 and len(out['graphs']) == 3
assert 'パス図' in out['graphs'][0]['title'] and out['graphs'][0]['png']
just = core.analyze(dict(method='cfa', predictors=list('abc'), assignments=groups[:3]))
assert any('自由度が0' in note for note in just['warnings'])
single = CFAAnalyzer(StatisticalDataset(x, x=list('abc')))
single.analyze(assignments=['F1']*3)
check_paths(CFAVisualizer(single), 1)
for ordered in [list(x), list('ace')]:
    frame = x.copy()
    for name in ordered:
        frame[name] = np.digitize(x[name], [-1, -.3, .3, 1])*3 + 1
    frame.loc[0, 'a'] = np.nan
    model = CFAAnalyzer(StatisticalDataset(frame, x=list(frame)))
    est = model.analyze(assignments=groups, ordinal=ordered).results
    assert np.allclose(est['標準化推定値']['因子負荷量'], [.8,-.8,.8,.8,.8,.8], atol=.06)
    assert abs(est['因子間相関'].iloc[0,1]-.5)<.07
    assert est['モデル適合度'].iloc[0]['SRMR'] < .04
    fit = est['モデル適合度'].iloc[0]
    from scipy.stats import chi2
    assert np.isclose(fit['p値'], chi2.sf(fit['χ²'], 8))
    assert .95 < fit['CFI'] <= 1 and fit['TLI'] > .95
    assert np.isclose(fit['RMSEA'], np.sqrt(max(0, fit['χ²']-8)/(8*(len(x)-2))))
    check_paths(CFAVisualizer(model), 2)
    core.load_csv(frame.to_csv(index=False).encode(), 'ordered.csv')
    core.configure([dict(name=n, type='ordinal' if n in ordered else 'numeric', use=True) for n in frame])
    out = core.analyze(dict(method='cfa', predictors=list(frame), assignments=groups))
    assert out['n'] == len(x)-1 and len(out['graphs']) == 3
    assert 'ULS' in str(out['preprocessing'])
    assert set(['χ²','p値','CFI','TLI','RMSEA']) <= set(out['tables'][0]['columns'])
    bad = model.analyze(assignments=groups, ordinal=ordered, correlated=False).results['モデル適合度'].iloc[0]
    assert bad['χ²'] > fit['χ²'] and bad['p値'] < .001 and bad['CFI'] < fit['CFI']
    assert bad['TLI'] < fit['TLI'] and bad['RMSEA'] > fit['RMSEA']
# Independent balanced binary pairs have tetrachoric asymptotic variance pi²/4.
from stats_program.cfa_analyzer import _correlation_covariance, _adjusted_statistic
binary = pd.DataFrame(np.indices((2,2,2)).reshape(3,-1).T, columns=list('abc'))
gamma = _correlation_covariance(binary, set(binary), np.eye(3), np.tril_indices(3,-1))
assert np.allclose(gamma, np.eye(3)*np.pi**2/4, atol=1e-6)
assert np.isclose(_adjusted_statistic(2*np.pi**2, gamma), 8)
three = CFAAnalyzer(StatisticalDataset(frame, x=list('abc')))
saturated = three.analyze(assignments=['F1']*3, ordinal=['a','c']).results['モデル適合度']
assert saturated['自由度'][0] == 0 and saturated['χ²'].isna().all()
print('CFA PASS')
