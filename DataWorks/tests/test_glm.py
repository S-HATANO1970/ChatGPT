import web_core as core
import numpy as np

rows = ['x,g,y,b'] + [f'{i%7},{i%3},{1+i%5},{"yes" if i%4 else "no"}' for i in range(80)]
schema = core.load_csv('\n'.join(rows).encode(), 'glm.csv')['variables']
core.configure([dict(v, type='category' if v['name'] in ('g','b') else 'numeric', isIdentifier=False) for v in schema])
for family in ('gaussian','poisson','gamma','binomial'):
    result = core.analyze(dict(method='glm', family=family, event='yes',
                               target='b' if family=='binomial' else 'y', predictors=['x','g']))
    assert result['graphs'] and len(result['tables']) >= 2 and result['n']==80
print('GLM OK')

from stats_program.glm_analyzer import GLMAnalyzer
from stats_program.statistical_dataset import StatisticalDataset
import pandas as pd

frame = pd.DataFrame({'x':[0]*4+[1]*4, 'y':[1,2,2,3,2,4,4,6], 'b':[0,0,0,1,0,1,1,1]})
for family, expected in [('gaussian',2), ('poisson',np.log(2)), ('gamma',np.log(2)), ('binomial',np.log(9))]:
    dataset = StatisticalDataset(frame, y='b' if family=='binomial' else 'y', x=['x'])
    model = GLMAnalyzer(dataset).analyze(family=family, event=1).results['model']
    np.testing.assert_allclose(model.params['x'], expected, rtol=1e-6)
for family, value in [('poisson',-1), ('poisson',.5), ('gamma',0)]:
    invalid = frame.astype(float)
    invalid.loc[0,'y'] = value
    try:
        GLMAnalyzer(StatisticalDataset(invalid, y='y', x=['x'])).analyze(family=family)
    except ValueError as exc:
        assert '目的変数' in str(exc)
    else:
        raise AssertionError(family)
print('GLM coefficients and validation OK')
