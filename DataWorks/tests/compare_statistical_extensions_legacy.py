"""Compare current outputs with saved pre-refactor web_core.py and statistical_extensions.py."""
import argparse
import importlib.util
import sys
from pathlib import Path

import matplotlib.pyplot as plt

root = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(root / 'python'), str(root / 'tests')]
from compare_ols_legacy import compare
import statistical_extensions as new_ext
import web_core as after

data = (root / 'tests' / 'extension_sample.csv').read_bytes()
cases = [
    dict(method='correlation', predictors=['介入前','介入後','学習時間'], correlation_type=method, controls=controls)
    for method, controls in [('pearson', []), ('spearman', []), ('kendall', []),
                             ('pearson', ['年齢']), ('spearman', ['年齢'])]
] + [dict(method='group', target='介入前', predictors=[group], group_test=test, dunn=dunn)
     for group,test,dunn in [('地域','brunner_munzel',True), ('地域','mann_whitney',True),
                             ('参加コース','kruskal',True), ('参加コース','kruskal',False)]
] + [dict(method='paired',target='介入前',predictors=['介入後'],difference_decimals=d) for d in (None,0,2)]


def snapshot(core, ext, csv, config):
    sys.modules['statistical_extensions'] = ext
    try:
        core.configure_plot_font(root / 'assets' / 'fonts' / 'NotoSansJP-Regular.otf')
        core.load_csv(csv, 'comparison.csv')
        result = core.analyze(config)
        result.pop('available_model_ids')
        result.pop('result_id')
        for table in result['tables']:
            table['csv'] = core.export_table(table.pop('id'))['csv']
        return result
    finally:
        sys.modules['statistical_extensions'] = new_ext



edge_cases = [
    (b'a,b,c,d\n1,4,1,2\n2,3,2,4\n3,2,3,6\n4,1,4,8\n5,,5,10\n',
     dict(method='correlation',predictors=['a','b'],controls=['c','d'])),
    (b'a,b\n1,1\n2,2\n3,3\n',dict(method='paired',target='a',predictors=['b'])),
    (b'y,g\n1,A\n1,A\n1,B\n1,C\n',dict(method='group',target='y',predictors=['g'],group_test='kruskal')),
    (b'y,g\n1,A\n2,B\n3,B\n',dict(method='group',target='y',predictors=['g'],group_test='brunner_munzel')),
]

def load_snapshot(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('legacy_web_core', type=Path)
    parser.add_argument('legacy_statistical_extensions', type=Path)
    args = parser.parse_args()
    before = load_snapshot(args.legacy_web_core, 'legacy_web_core')
    old_ext = load_snapshot(args.legacy_statistical_extensions, 'legacy_statistical_extensions')
    # Warm up Matplotlib so first-use warnings cannot affect either comparison.
    plt.close(plt.figure())
    scenarios = [(data, config) for config in cases] + edge_cases
    for csv, config in scenarios:
        compare(snapshot(before, old_ext, csv, config), snapshot(after, new_ext, csv, config))
    print(f'Matched tables, warnings, CSV and PNG for {len(scenarios)} scenarios.')
