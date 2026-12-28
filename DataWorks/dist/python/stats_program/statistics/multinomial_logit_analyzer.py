"""Baseline-category multinomial logistic regression."""
from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.special import softmax
from scipy.stats import chi2, norm
from statsmodels.discrete.discrete_model import MNLogit

from stats_program.analysis_output import AnalysisOutput
from stats_program.ols_analyzer import OLSDesign, _RegressionAnalyzer


@dataclass
class MultinomialLogitModel:
    design: OLSDesign
    columns: list
    levels: list
    coefficients: np.ndarray

    def predict(self, frame):
        x = self.design.prediction_matrix(frame, self.columns)
        logits = np.column_stack((np.zeros(len(frame)), x @ self.coefficients))
        return pd.DataFrame(softmax(logits, axis=1), index=frame.index, columns=self.levels)


class MultinomialLogitAnalyzer(_RegressionAnalyzer):
    def analyze(self, *, reference=None):
        y, design, x, xc, _ = self._fit_design(self.y)
        levels = sorted(y.unique())
        n, p = xc.shape
        k = len(levels)
        if not 3 <= k <= 20:
            raise ValueError('欠損除外後に目的変数が3〜20カテゴリ必要です。')
        if reference is not None:
            if reference not in levels:
                raise ValueError('欠損除外後に基準カテゴリがありません。')
            levels.remove(reference)
            levels.insert(0, reference)
        if n*(k+3) > 900000 or p*(k-1) > 500:
            raise ValueError('予測表または係数の数が多すぎます。行数、カテゴリ数、説明変数を減らしてください。')
        codes = pd.Categorical(y, categories=levels).codes.astype(int)
        # Fit on standardized columns and transform each covariance block back.
        transform = np.eye(p)
        scales = x.std(ddof=0).to_numpy()
        transform[0, 1:] = -x.mean().to_numpy()/scales
        transform[1:, 1:] = np.diag(1/scales)
        message = '安定した推定ができません。完全分離や件数の少ないカテゴリを確認してください。'
        try:
            with np.errstate(over='raise', invalid='raise', divide='raise'):
                fit = MNLogit(codes, xc.to_numpy() @ transform).fit(disp=False, maxiter=100)
                cov = fit.cov_params()
                if (not fit.mle_retvals['converged'] or not np.isfinite(fit.llf)
                        or not np.isfinite(cov).all() or np.linalg.cond(cov) > 1e12):
                    raise ValueError(message)
                np.linalg.cholesky(cov)
        except (np.linalg.LinAlgError, FloatingPointError) as exc:
            raise ValueError(message) from exc
        beta = transform @ fit.params
        self.model = MultinomialLogitModel(design, list(x.columns), levels, beta)
        probs = self.model.predict(self.X.loc[y.index])
        counts = np.bincount(codes)
        null = counts @ np.log(counts/n)
        lr, df = 2*(fit.llf-null), (k-1)*(p-1)
        self.add_result('モデル適合度', {'分析件数': n, 'カテゴリ数': k, '対数尤度（切片のみ）': null,
            '対数尤度': fit.llf, 'AIC': fit.aic, 'BIC': fit.bic, 'McFaddenの疑似R²': 1-fit.llf/null,
            '尤度比χ²': lr, '自由度': df, '尤度比検定のp値': chi2.sf(lr, df),
            '正解率（分析データ）': np.mean(probs.to_numpy().argmax(axis=1) == codes)})
        tables = []
        for j, level in enumerate(levels[1:]):
            block = slice(j*p, (j+1)*p)
            se = np.sqrt(np.diag(transform @ cov[block, block] @ transform.T))
            b = beta[:, j]
            with np.errstate(over='ignore'):
                tables.append(pd.DataFrame({'比較カテゴリ': level, '基準カテゴリ': levels[0],
                    '項目': ['切片', *x.columns], '係数B': b, '標準誤差': se, 'z': b/se,
                    'p値': 2*norm.sf(abs(b/se)), 'オッズ比': np.exp(b),
                    'OR 95%下限': np.exp(b-1.959964*se), 'OR 95%上限': np.exp(b+1.959964*se)}))
        self.add_result('回帰係数とオッズ比', pd.concat(tables, ignore_index=True))
        predicted = probs.idxmax(axis=1)
        self.add_result('混同行列（分析データ）', pd.crosstab(y, predicted).reindex(
            index=levels, columns=levels, fill_value=0).rename_axis('実測').add_prefix('予測 ').reset_index())
        self.add_result('各行の予測確率', pd.DataFrame({'CSV行番号': y.index+2, '実測': y.to_numpy(),
            '予測': predicted.to_numpy(), **{f'P({v})': probs[v].to_numpy() for v in levels}}))
        return AnalysisOutput(self.results)
