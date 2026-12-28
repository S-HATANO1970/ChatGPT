import numpy as np
import pandas as pd
from typing import SupportsIndex,Tuple
from scipy import stats
from numpy.typing import ArrayLike
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.analysis_output import AnalysisOutput

class DescriptiveAnalyzer(BaseAnalyzer):
    def __init__(self, dataset: StatisticalDataset, bins: ArrayLike | SupportsIndex = "auto", range:Tuple[float, float]|None=None):
        """
        DescriptiveAnalyzerクラスの初期化メソッド。
        Args:
            dataset (StatisticalDataset): 分析対象のデータセット。
            bins (ArrayLike | SupportsIndex): ヒストグラムのビン。
            range (Tuple[float, float]|None): 分析に含める値の範囲。
        """
        super().__init__(dataset, has_explanatory_variables = False)
        self.vars:pd.Series = self.y
        self.bins = bins
        self.range = range
        
    def analyze(self, bins: ArrayLike | SupportsIndex | None = None, range=None) -> AnalysisOutput:
        """
        データセットを分析し、記述統計量を計算する。
        Args:
            bins (ArrayLike | SupportsIndex | None): ヒストグラムのビン。
            range (Tuple[float, float]|None): 分析に含める値の範囲。
        """
        if(range is not None):
            self.range = range
        if(bins is not None):
            self.bins = bins
        
        self.hist, self.bins_array = np.histogram(self.vars, bins = self.bins, range=self.range)
        # 基本統計量の計算
        self.stat = {
            'N': len(self.vars),
            'mean': self.vars.mean(),
            'median': self.vars.median(),
            'std': self.vars.std(),  # 不偏標準偏差
            'var': self.vars.var(),  # 不偏分散
            'min': self.vars.min(),
            'Q1': self.vars.quantile(0.25),
            'Q3': self.vars.quantile(0.75),
            'max': self.vars.max(),
            'skewness': float(stats.skew(self.vars)),  # 歪度
            'kurtosis': float(stats.kurtosis(self.vars)),  # 尖度
            'range': self.vars.max() - self.vars.min(),  # 範囲（最大値 - 最小値）
            'IQR': self.vars.quantile(0.75) - self.vars.quantile(0.25),  # 四分位範囲
            'Missing value': self.vars.isna().sum()
        }
        
        # 度数分布表の計算
        self.freq_dist = pd.DataFrame({
            'bin_start': self.bins_array[:-1],
            'bin_end': self.bins_array[1:],
            'frequency': self.hist,
            'relative_freq':self.hist / len(self.vars)
        })

        self.add_result("descriptive_stats", self.stat)
        self.add_result("frequency_distribution", self.freq_dist)
        
        return AnalysisOutput(self.results)


class OrdinalDescriptiveAnalyzer(BaseAnalyzer):
    """同じ尺度の設問を、設問ごとの有効回答で集計する。"""

    def __init__(self, dataset):
        super().__init__(dataset, has_explanatory_variables=False)

    def analyze(self, *, scale='', labels='', width=None, moments=False):
        frame = pd.concat([self.dataset.response_variable, self.dataset.explanatory_variables], axis=1)
        observed = {int(x) for name in frame for x in frame[name].dropna().unique()}
        try:
            levels = [int(x) for x in scale.replace('、', ',').split(',')] if scale.strip() else sorted(observed)
        except ValueError:
            raise ValueError('尺度は整数をカンマで区切って指定してください。') from None
        if not observed.issubset(levels) or len(set(levels)) != len(levels):
            raise ValueError('すべての回答値を重複なく尺度に含めてください。')
        k = len(levels)
        names = [x.strip() for x in labels.replace('、', ',').split(',')] if labels.strip() else []
        if names and (len(names) != k or not all(names)):
            raise ValueError('値ラベルは各段階に1つずつ指定してください。')
        self.labels = [f'{v} {names[i]}' if names else str(v) for i, v in enumerate(levels)]
        if width in (None, ''):
            width = min(2, k // 2)
        elif type(width) is not int or not 1 <= width <= k // 2:
            raise ValueError('上位・下位の段階数は1以上、尺度の段階数の半分以下にしてください。')
        if moments and levels != sorted(levels) and levels != sorted(levels, reverse=True):
            raise ValueError('任意順の場合は平均・分散のチェックを外してください。')
        summaries, distributions, boxes, percentages = [], [], [], []
        for name in frame:
            x = frame[name].dropna()
            n = len(x)
            if not n:
                raise ValueError(f'「{name}」に有効な回答がありません。')
            counts = x.value_counts().reindex(levels, fill_value=0).to_numpy()
            cumulative = counts.cumsum()
            pct = counts * 100.0 / n
            percentages.append(pct)
            def quantile(p):
                return self.labels[np.searchsorted(cumulative, max(1, np.ceil(n*p)))]
            row = {'変数': name, '有効数': n, '欠損数': len(frame)-n,
                   '最小': quantile(0), '第1四分位': quantile(.25), '中央値': quantile(.5),
                   '第3四分位': quantile(.75), '最大': quantile(1),
                   '最頻値': '、'.join(self.labels[i] for i in np.flatnonzero(counts == counts.max()))}
            if moments:
                row.update({'平均': x.mean(), '標準偏差（標本）': x.std(), '不偏分散': x.var()})
            summaries.append(row)
            distributions.append(pd.DataFrame({'変数': name, '回答': self.labels, '度数': counts,
                '相対度数（%）': pct, '累積相対度数（%）': cumulative * 100.0 / n}))
            if width:
                boxes.append({'変数': name, f'下位{width}段階（%）': pct[:width].sum(),
                    '中間（%）': pct[width:k-width].sum(), f'上位{width}段階（%）': pct[-width:].sum(),
                    '最高段階（%）': pct[-1]})
        self.percentages = np.array(percentages)
        self.items = list(frame)
        self.add_result('順序尺度の基本統計量', pd.DataFrame(summaries))
        self.add_result('回答別の度数分布', pd.concat(distributions, ignore_index=True))
        if boxes:
            self.add_result('回答割合', pd.DataFrame(boxes))
        return AnalysisOutput(self.results)
