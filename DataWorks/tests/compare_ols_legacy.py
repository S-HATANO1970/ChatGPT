"""Compare current OLS with a saved pre-refactor web_core.py in native Python."""
import argparse
import importlib.util
import sys
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'python'))


def cases():
    rng = np.random.default_rng(73)
    x = rng.uniform(-2, 3, 40)
    z = x + rng.normal(0, .1, 40)
    g = np.tile(['B', 'C', 'A', 'A'], 10)
    y = 4 + 2*x - .2*z + .3*x*x + .1*x**3 + (g == 'B')*x + rng.normal(0, .4, 40)
    frame = pd.DataFrame(dict(y=y, x=x, z=z, g=g))
    frame.loc[4, 'x'] = np.nan
    return frame.to_csv(index=False).encode(), [
        (dict(predictors=['x']), dict(x=1.5)),
        (dict(predictors=['x', 'z']), dict(x=1.5, z=1.3)),
        (dict(predictors=['x', 'z', 'g'], interactions=[['g', 'x'], ['z', 'x']],
              squares=['z'], degrees={'x': 3}, center_numeric=True), dict(x=1.5, z=1.3, g='B')),
    ]


def snapshot(core):
    data, configurations = cases()
    core.load_csv(data, 'comparison.csv')
    outputs = []
    for config, values in configurations:
        with patch.object(core, '_plot', create=True, return_value=None) as plots, patch.object(core, '_render_graph', create=True, return_value=None) as renders:
            result = core.analyze(dict(method='ols', target='y', **config))
        model = result.pop('prediction_model')
        prediction = core.predict_new(dict(model_id=model.pop('id'), values=values))
        prediction.pop('model_id')
        exports = core._result_exports[result.pop('result_id')]
        result.pop('available_model_ids')
        for table in result['tables']:
            table['export'] = exports[table.pop('id')][1].values.tolist()
        outputs.append([result, model, prediction, [call.args[0] for call in plots.call_args_list + renders.call_args_list]])
    return outputs


def compare(left, right):
    if isinstance(left, dict):
        assert left.keys() == right.keys(), (left.keys(), right.keys())
        for key in left:
            compare(left[key], right[key])
    elif isinstance(left, list):
        assert len(left) == len(right)
        for a, b in zip(left, right):
            compare(a, b)
    elif isinstance(left, (float, np.floating)):
        np.testing.assert_allclose(left, right, rtol=1e-10, atol=1e-12)
    else:
        assert left == right, (left, right)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('legacy_web_core', type=Path)
    args = parser.parse_args()
    spec = importlib.util.spec_from_file_location('legacy_web_core', args.legacy_web_core)
    before = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(before)
    import web_core as after

    baseline = snapshot(before)
    compare(baseline, snapshot(after))
    print(f'Legacy and refactored results match for {len(baseline)} configurations')
