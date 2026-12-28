"""Internal consistency of a scale and agreement between two raters."""
import numpy as np
import pandas as pd
from scipy.optimize import least_squares
from sklearn.metrics import cohen_kappa_score
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.analysis_output import AnalysisOutput
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.scale_matrix_analyzer import ScaleMatrixAnalyzer


def alpha(cov):
    p = len(cov)
    if p<2 or cov.sum()<=np.finfo(float).eps*np.trace(cov):
        return np.nan
    return p/(p-1)*(1-np.trace(cov)/cov.sum())


def omega(matrix):
    """Standardized one-factor omega using off-diagonal least squares."""
    if len(matrix)<3 or np.linalg.eigvalsh(matrix)[0]<-1e-7:
        return np.nan
    values, vectors = np.linalg.eigh(matrix)
    idx = np.triu_indices(len(matrix),1)
    initial = vectors[:,-1]*np.sqrt(values[-1])
    fit = least_squares(lambda x: (np.outer(x,x)-matrix)[idx], initial.clip(-.95,.95),bounds=(-1.,1.))
    if not fit.success or np.max(abs(fit.x))>.99999 or np.linalg.matrix_rank(fit.jac)<len(matrix):
        return np.nan
    signal = fit.x.sum()**2
    return signal/(signal+np.sum(1-fit.x**2))


class ReliabilityAnalyzer(BaseAnalyzer):
    def analyze(self, *, ordinal, reverse=(), method='pearson', agreement=False):
        data = self.X.copy()
        if not 2 <= len(data.columns) <= 20 or not set(reverse).issubset(data):
            raise ValueError('対象項目を2〜20個選び、逆転項目は対象の中から指定してください。')
        for name in set(reverse):
            data[name] = data[name].max()-data[name]+data[name].min()
        matrix = ScaleMatrixAnalyzer(StatisticalDataset(data,x=list(data))).analyze(
            method=method,ordinal=ordinal).results['matrix']
        raw = data.cov().to_numpy()
        corr = matrix.to_numpy()
        self.add_result('信頼性係数', {'有効回答数':len(data),'項目数':len(data.columns),
            'Cronbachのα（元の得点）':alpha(raw),
            '順序尺度版α' if set(ordinal)==set(data) and method in ('mixed','polychoric') else '標準化α':alpha(corr),
            'McDonaldのω（標準化・1因子）':omega(corr)})
        rows = []
        for i,name in enumerate(data):
            mask = np.arange(len(data.columns))!=i
            others = data.loc[:,mask].sum(axis=1)
            rows.append((name,'あり' if name in reverse else 'なし',data[name].mean(),
                data[name].corr(others) if others.nunique()>1 else np.nan,
                alpha(raw[np.ix_(mask,mask)]),alpha(corr[np.ix_(mask,mask)])))
        self.add_result('項目分析',pd.DataFrame(rows,columns=['項目','逆転','平均','修正I-T相関','削除時α（元の得点）','削除時α（相関行列）']))
        self.add_result('項目間相関',matrix)
        if agreement:
            if len(data.columns)!=2 or len(ordinal)!=2:
                raise ValueError('重み付きκには同じ尺度の順序変数を2つ選択してください。')
            a,b = data.to_numpy().T
            if len(np.union1d(a,b))>50:
                raise ValueError('重み付きκは2項目を合わせて50段階までです。評価尺度を確認してください。')
            self.add_result('評価者間一致度',{'完全一致率':np.mean(a==b),
                '線形重み付きκ':cohen_kappa_score(a,b,weights='linear'),
                '二乗重み付きκ':cohen_kappa_score(a,b,weights='quadratic')})
        return AnalysisOutput(self.results)
