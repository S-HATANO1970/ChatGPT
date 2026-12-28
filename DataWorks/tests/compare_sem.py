"""Optional live lavaan comparison (node tests/run.cjs --sem-reference)."""
import numpy as np
import pandas as pd
from stats_program.sem_analyzer import SEMAnalyzer
from stats_program.statistical_dataset import StatisticalDataset

data = pd.read_csv('sem_data.csv')
expected = np.loadtxt('sem_expected.txt')
models = [
    (['u','v','w'], ['']*3, [['u','v','~',''],['v','w','~','']]),
    (list(data)[3:]+['w'], ['F']*3+['G']*3+[''],
     [['F','G','~',''],['G','w','~',''],['F','w','~','0.25'],['x1','x4','~~','']])
]
for (names,groups,paths),reference in zip(models,expected):
    a = SEMAnalyzer(StatisticalDataset(data[names],x=names))
    t = a.analyze(groups,paths,loadings={'x2':'a','x3':'a'}).results
    fit = t['モデル適合度'].iloc[0]
    reg = t['構造パス'].iloc[:2]
    actual = [fit[k] for k in ['χ²','自由度','CFI','TLI','RMSEA','SRMR','AIC','BIC']]
    actual.extend([*reg['推定値'],*reg['標準誤差'],t['修正指標（上位20件）'].MI.max()])
    np.testing.assert_allclose(actual,reference,rtol=1e-5,atol=1e-5)
    print('lavaan PASS', names)

assert expected.shape==(6,13)
for reference,(mixed,est) in zip(expected[2:],[(v,e) for v in [False,True] for e in ['uls','dwls']]):
    z = data.iloc[:,3:].copy()
    ordinal = list(z)[:4 if mixed else 6]
    for v in ordinal:
        z[v] = np.digitize(z[v],[-1,-.25,.25,1])+1
    a = SEMAnalyzer(StatisticalDataset(z,x=list(z)))
    t = a.analyze(['F']*3+['G']*3,[['F','G','~','']],ordinal=ordinal,estimator=est).results
    pe = pd.concat([t['測定モデル'],t['構造パス']],ignore_index=True)
    actual = np.r_[pe['推定値'],pe['標準誤差'].iloc[[1,2,4,5,6]],t['モデル適合度']['補正χ²']]
    # Two-step empirical influence weights differ from lavaan's weight estimator.
    # Check absolute differences separately on this fixed 600-case fixture.
    err = np.abs(actual-reference)
    assert np.isfinite(err).all()
    assert err[:7].max() < (0.0001 if est=='uls' else 0.005), err
    assert err[7:12].max() < 0.003, err
    assert err[12] < 0.3, err
    print('lavaan PASS',mixed,est,'max |delta| (est, SE, adjusted chi2)',
          err[:7].max(),err[7:12].max(),err[12])
