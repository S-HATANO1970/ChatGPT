"""Japanese presentation of structured results from statistical_extensions."""

DESCRIPTIVE_LABELS = {
    'n': '標本サイズ', 'mean': '平均', 'sd': '標準偏差', 'median': '中央値',
    'q1': '第1四分位数', 'q3': '第3四分位数', 'min': '最小', 'max': '最大',
}

TEST_LABELS = {
    'two_sample': {'group_a': '群A', 'group_b': '群B', 'statistic': '検定統計量', 'pvalue': 'p値',
                   'relative_effect': '相対効果（群Bが大きい方向）', 'computation': '計算方法'},
    'kruskal': {'statistic': 'H統計量', 'df': '自由度', 'pvalue': 'p値', 'epsilon_squared': 'ε²（H/(N−1)）'},
    'paired': {'n': '有効ペア数', 'zero_count': '差0のペア数', 'nonzero_count': '順位計算のペア数',
               'ties': '絶対差の同順位', 'statistic': '検定統計量', 'pvalue': 'p値', 'computation': '計算方法'},
}

DUNN_LABELS = {
    'group_a': '群A', 'group_b': '群B', 'z': 'z値（A−B）', 'pvalue': '未補正p値',
    'adjusted_pvalue': 'Holm補正後p値', 'decision': '判定',
}


def display_test(kind, result):
    values = {name: result[name] for name in TEST_LABELS[kind]}
    if kind == 'two_sample':
        values['group_a'], values['group_b'] = str(values['group_a']), str(values['group_b'])
    if 'computation' in values:
        labels = {'t_approximation': 't分布近似', 'unavailable': '算出不可'}
        values['computation'] = labels.get(values['computation'], values['computation'])
    return {label: values[name] for name, label in TEST_LABELS[kind].items()}


def display_dunn(comparisons):
    decisions = {'significant': '有意差あり', 'not_significant': '有意差なし', 'unavailable': '算出不可'}
    return comparisons.assign(group_a=comparisons['group_a'].map(str),
                              group_b=comparisons['group_b'].map(str),
                              decision=comparisons['decision'].map(decisions)).rename(columns=DUNN_LABELS)


def correlation_notes(diagnostics):
    messages = {
        'constant_variable': lambda name: f'「{name}」は定数または有効値不足です。対角の1は表示上の規約で、相関が推定できたことを意味しません。',
        'unavailable_pair': lambda a, b: f'{a} × {b}：有効件数が3件未満、または定数のため相関・p値は算出不可です。',
        'insufficient_sample': lambda n, k, df: f'偏相関は標本数不足です（n={n}、統御変数k={k}、自由度n−k−2={df}）。',
        'constant_control': lambda : '統御変数が定数のため偏相関を算出できません。統御変数を見直してください。',
        'dependent_controls': lambda : '統御変数間に完全な線形従属があります。重複・従属する統御変数を外してください。偏相関は算出不可です。',
        'zero_residual_variance': lambda name: f'「{name}」は定数または残差分散が0のため偏相関は算出不可です。対角の1は表示上の規約です。',
    }
    return [messages[code](*args) for code, *args in diagnostics]


def test_notes(kind, diagnostics, decimals=None):
    introductions = {
        'two_sample': ['独立した観測を前提とした両側検定です。単純な中央値の差の検定ではありません。',
             '相対効果 p=P(X<Y)+0.5P(X=Y)：Xは群A、Yは群B。0.5より大きいほど群Bの値が大きい傾向です。'],
        'kruskal': ['独立した観測を前提に、群の分布を順位で比較する両側の検定です。単純な中央値の差の検定ではありません。',
             '順位効果量 ε²=H/(N−1)（同順位補正後のHを使用、数値誤差は0〜1に制限）。'],
        'paired': ['同じ行を同じ対象のペアとみなし、2変数のいずれかが欠損・無限値の行を除外します。',
             '差は第2変数−第1変数。差の分布が0を中心に対称であるという帰無仮説の両側検定です。対象間の独立性を前提とします。',
             'zero_method=wilcox：差0のペアは順位計算から除外します。連続性補正は行いません。',
             '差の計算で丸め誤差により同順位が分かれる場合があります。必要なら測定精度に合わせた差の丸め桁数を指定してください。'],
    }
    messages = {
        'two_sample': {
            'small_brunner_munzel_sample': 'いずれかの群が10件未満です。Brunner–Munzelのt近似は小標本で不正確な場合があります。本機能は置換検定を行いません。',
            'insufficient_group': 'Brunner–Munzelには各群2件以上が必要です。検定は算出不可です。',
            'undefined_variance': 'Brunner–Munzelは極端な同順位・完全分離などで分散を推定できません。検定は算出不可です。相対効果のみ表示します。',
            'mann_whitney_method': 'Mann–Whitneyは小さい方の群が8件以下かつ同順位なしの場合exact、それ以外は同順位補正・連続性補正ありの正規近似です。小標本かつ同順位ありでは近似に注意してください。',
            'all_equal': '全観測値が同じです。分布の差を示す情報はありません。',
        },
        'kruskal': {
            'all_equal': '全観測値が同じため、Kruskal–Wallis・Dunn検定は算出不可です。',
            'small_kruskal_sample': '5件未満の群があります。Kruskal–Wallisのカイ二乗近似、Dunnの正規近似の精度に注意してください。',
        },
        'paired': {
            'insufficient_nonzero_pairs': '有効ペアが2件未満、または全ペアの差が0のため検定は算出不可です。',
            'wilcoxon_method': '50ペア以下で差0・絶対差の同順位がない場合はexact。それ以外は同順位を考慮した正規近似です（SciPy 1.14.1）。',
            'small_wilcoxon_sample': '順位計算に使用するペアが10件未満です。同順位・差0を含む小標本の正規近似の精度に注意してください。',
            'rounded_difference': f'差を小数点以下{decimals}桁に丸めました。差の記述統計・検定は丸め後の値です。',
        },
    }
    return introductions[kind] + [messages[kind][code] for code in diagnostics]
