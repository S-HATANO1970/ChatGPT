import numpy as np
import pandas as pd
import web_core as core
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.sem_analyzer import SEMAnalyzer


def check_sem():
    rng = np.random.default_rng(23)
    u,e,h = rng.normal(size=(3,800))
    v = .6*u+e
    w = .4*v+.25*u+h
    data = pd.DataFrame(dict(u=u,v=v,w=w))
    edges = [['u','v','~',''],['v','w','~',''],['u','w','~','']]
    args = dict(assignments=['']*3,paths=edges,compare=2,bootstrap=100)
    a = SEMAnalyzer(StatisticalDataset(data,x=list(data)))
    t = a.analyze(**args).results
    assert t['モデル適合度'].iloc[0]['自由度']==0
    assert t['モデル比較'].iloc[1]['Δχ²']>10
    assert np.allclose(t['構造パス']['推定値'][1:],np.linalg.lstsq(
        np.column_stack([v,u,np.ones(len(u))]),w,rcond=None)[0][:2],atol=1e-5)
    eff = t['効果の分解']
    ind = eff[(eff['起点']=='u')&(eff['終点']=='w')&(eff['効果']=='間接')].iloc[0]
    assert ind['Bootstrap下限']>0 and np.isclose(ind['推定値'],np.prod(t['構造パス']['推定値'][:2]))
    for bad in [edges[:1]+[['v','u','~','']],edges[:1]+[['u','v','~~','']]]:
        try:
            a.analyze(['']*3,bad)
        except ValueError:
            pass
        else:
            raise AssertionError('invalid model accepted')
    items = pd.DataFrame(np.column_stack([u,.8*u,.8*u,v,.9*v,1.2*v])+
                         rng.normal(size=(len(u),6))*.6,columns=list('abcdef'))
    items['w'] = w
    core.load_csv(items.to_csv(index=False).encode(),'sem.csv')
    result = core.analyze(dict(method='sem',predictors=list(items),
        assignments=['F1']*3+['F2']*3+[''],loadings={'b':'k','c':'k'},
        paths=[['F1','F2','~',''],['F2','w','~',''],['F1','w','~','0.25'],['a','d','~~','']],compare=3))
    assert result['graphs'][0]['png']
    tables = {t['title']:t['rows'] for t in result['tables']}
    assert tables['測定モデル'][1][3]==tables['測定モデル'][2][3] or np.isclose(tables['測定モデル'][1][3],tables['測定モデル'][2][3])
    assert abs(tables['構造パス'][0][3]-.6)<.15
    assert tables['修正指標（上位20件）']
    for cols in [list(items),list('abcdef')]:
        frame = items.copy()
        for col in cols:
            frame[col] = np.digitize(frame[col],[-.9,-.25,.25,.9])
        core.load_csv(frame.to_csv(index=False).encode(),'ordinal_sem.csv')
        core.configure([dict(name=n,type='ordinal' if n in cols else 'numeric',use=True) for n in frame])
        cfg = dict(method='sem',predictors=list(frame),assignments=['F1']*3+['F2']*3+[''],
                   paths=[['F1','F2','~',''],['F2','w','~',''],['F1','w','~','']],compare=2)
        for estimator in ['auto','uls']:
            out = core.analyze(dict(**cfg,estimator=estimator))
            tables = {v['title']:v['rows'] for v in out['tables']}
            assert len(tables['順序尺度の閾値'])==len(cols)*4
            assert tables['モデル適合度'][0][0]==('DWLS' if estimator=='auto' else 'ULS')
            assert abs(tables['構造パス'][0][4]-.52)<.14
            assert tables['構造パス'][0][5]>0
            assert tables['モデル比較'][1][-1]<.05 and out['graphs']
        try:
            core.analyze(dict(**cfg,estimator='ml'))
        except ValueError as e:
            assert 'DWLS' in str(e)
        else:
            raise AssertionError('ordinal ML accepted')
    for method in ['uls','dwls']:
        continuous = a.analyze(['']*3,edges,estimator=method).results
        assert np.allclose(continuous['構造パス']['推定値'],t['構造パス']['推定値'],atol=1e-5)
    binary = data.copy()
    binary.u = (binary.u>0).astype(int)
    binary.v = np.digitize(binary.v,[-.5,.5])
    b = SEMAnalyzer(StatisticalDataset(binary,x=list(binary)))
    boot = b.analyze(['']*3,edges,ordinal=['u','v'],bootstrap=100).results
    assert np.isfinite(boot['効果の分解']['Bootstrap下限']).all()
    assert boot['順序尺度の閾値'].shape==(3,3)
    assert boot['分散・共分散'].iloc[0]['推定値']==1
    try:
        a.analyze(['']*3,edges,ordinal=['u'])
    except ValueError as e:
        assert '10段階' in str(e)
    else:
        raise AssertionError('too many categories accepted')
    print('SEM PASS')


check_sem()
