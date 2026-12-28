"""Inference and apparent performance for a binary logistic model."""
import numpy as np
import pandas as pd

from stats_program.analysis_output import AnalysisOutput
from stats_program.logistic_regression_analyzer import LogisticRegressionAnalyzer


class BinaryLogitAnalyzer(LogisticRegressionAnalyzer):
    def analyze(self, *, event=None, focal=None):
        from sklearn.metrics import confusion_matrix, roc_curve, roc_auc_score

        levels = sorted(self.y.dropna().unique())
        if len(levels) != 2:
            raise ValueError('欠損除外後の目的変数に2種類の値が必要です。')
        if event is None:
            event = levels[1]
        if event not in levels:
            raise ValueError('指定されたイベントが目的変数にありません。')
        if event == levels[0]:
            levels.reverse()
        self.y = self.y.astype(pd.CategoricalDtype(levels, ordered=True))
        for name in self.Xnames:
            if self.X[name].nunique() < 2:
                raise ValueError(f'「{name}」の値が一定です。説明変数から外してください。')
        if not focal:
            focal = next((k for k in self.Xnames if k not in self.categorical), self.Xnames[0])
        if focal not in self.Xnames:
            raise ValueError('予測確率曲線の横軸には説明変数を選択してください。')
        super().analyze()
        r = self.results
        y, p = r['observed'].to_numpy(), r['fitted_values'].to_numpy()
        tn, fp, fn, tp = confusion_matrix(y, p >= .5, labels=[0, 1]).ravel()
        r['confusion'] = pd.DataFrame([[tn, fp], [fn, tp]],
            index=pd.Index(levels, name='実測'), columns=[f'予測 {v}' for v in levels])
        r['metrics'] = {'ROC AUC': roc_auc_score(y, p), 'Brierスコア': np.mean((y-p)**2),
                        '正解率': (tn+tp)/len(y), '感度': tp/(tp+fn), '特異度': tn/(tn+fp)}
        r['roc'] = roc_curve(y, p)[:2]
        # Quantile bins keep equal predictions together, including constant risks.
        bins = np.quantile(p, np.arange(1, 10)/10)
        groups = p if len(np.unique(p)) <= 10 else np.searchsorted(bins, p, side='left')
        r['calibration'] = pd.DataFrame({'p': p, 'y': y}).groupby(groups).agg(
            件数=('p', 'size'), 平均予測確率=('p', 'mean'), 実測割合=('y', 'mean')).reset_index(drop=True)
        r['focal'] = focal
        model = r['model']
        categories = model.design.category_levels
        x = self.X.loc[r['observed'].index]
        fixed = {k: categories[k][0] if k in categories else x[k].median()
                 for k in self.Xnames if k != focal}
        grid = categories[focal] if focal in categories else np.linspace(x[focal].min(), x[focal].max(), 150)
        frame = pd.DataFrame({**fixed, focal: grid})
        r['fixed'] = fixed
        r['curve'] = model.predict(frame).set_axis(grid)
        return AnalysisOutput(r)
