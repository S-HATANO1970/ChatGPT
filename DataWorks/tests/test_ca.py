import numpy as np
import pandas as pd
import web_core as core
from stats_program.correspondence_analyzer import CorrespondenceAnalyzer
from stats_program.statistical_dataset import StatisticalDataset


def ca_fixture(matrix):
    a = np.array(matrix)
    df = pd.DataFrame(np.repeat(np.indices(a.shape).reshape(2,-1).T,a.ravel(),axis=0),columns=['A','B'])
    return CorrespondenceAnalyzer(StatisticalDataset(df,y='B',x=['A'])).analyze()


axes, rows, cols, counts = ca_fixture([[4,1,1],[1,3,2],[1,2,3]])
np.testing.assert_allclose(axes.iloc[:,2], [1/4,1/36])
np.testing.assert_allclose(axes.iloc[:,3], [90,10])
for frame in (rows, cols):
    np.testing.assert_allclose(frame.iloc[:,5::3].sum(),100)
    np.testing.assert_allclose(frame.iloc[:,6::3].sum(axis=1),1)
for a in ([[2,0],[0,3]],[[1,2,3],[3,2,1]],[[1,2,3],[2,2,2],[3,2,1]]):
    assert len(ca_fixture(a)[0])==1
assert ca_fixture([[2,2],[3,3]])[0].empty
raw=b'A,B\na,a\na,b\nb,b\nb,b\nc,\n'
schema=core.load_csv(raw,'ca.csv')['variables']
core.configure([dict(v,type='category',isIdentifier=False,use=True) for v in schema])
cfg=dict(method='ca',target='B',predictors=['A'])
result=core.analyze(cfg)
assert result['n']==4 and 'c' in result['warnings'][0]
assert result['tables'][3]['rows']==core.analyze(dict(cfg,method='cross'))['tables'][0]['rows']
assert 'cos²' in core.export_table(result['tables'][1]['id'])['csv']
from scipy.stats import chi2_contingency
matrix = np.array([[2,5,0],[3,4,1],[6,2,1],[1,4,5]])
a, x, y, _ = ca_fixture(matrix)
b, u, v, _ = ca_fixture(matrix.T)
np.testing.assert_allclose(a.iloc[:,2],b.iloc[:,2])
np.testing.assert_allclose(a.iloc[:,2].sum(),chi2_contingency(matrix, correction=False)[0]/matrix.sum())
np.testing.assert_allclose(abs(x.iloc[:,4::3]),abs(v.iloc[:,4::3]),atol=1e-12)
assert np.isnan(ca_fixture([[1,2,3],[2,2,2],[3,2,1]])[1].iloc[1,6])
settings=dict(row='A',col='B',x=0,y=1,mode='row',active=True)
meta=dict(variables=[dict(name=n,type='category',use=True,isIdentifier=False) for n in 'AB'],
          confirmed=True,labels={},transforms=[],ca=settings)
import json
meta['dashboardGroups']=[dict(name='グループA',rules=[dict(name='A',type='category',values=['a'])])]
meta['dashboardLayout']=dict(active=0,boards=[dict(name='画面A',cards=[dict(kind='number',column='A',metric='n',width=4)])])
restored=json.loads(core.open_project(core.save_project(raw,meta))[1])['metadata']
assert restored['ca']==settings
assert restored['dashboardGroups']==meta['dashboardGroups']
assert restored['dashboardLayout']==meta['dashboardLayout']
core.load_csv(b'A,B\na,a\na,b\nb,\n','single.csv')
core.configure(meta['variables'])
try:
    core.analyze(cfg)
except ValueError as exc:
    assert '2種類' in str(exc)
else:
    raise AssertionError('Single category accepted')
print('CA tests passed')
