"""Fit a binary logistic regression and reuse its design for prediction."""
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from stats_program.analysis_output import AnalysisOutput
from stats_program.ols_analyzer import OLSDesign, VIF_THRESHOLD, _RegressionAnalyzer


@dataclass
class LogisticRegressionModel:
    """Fitted result, training design, and response labels in 0/1 order."""

    fitted: Any
    design: OLSDesign
    columns: list[str]
    classes: tuple

    def predict(self, frame: pd.DataFrame) -> pd.DataFrame:
        """Return the probability of classes[1] and its 95% confidence interval."""
        matrix = self.design.prediction_matrix(frame, self.columns)
        with np.errstate(over='ignore', invalid='ignore'):
            prediction = self.fitted.get_prediction(matrix).summary_frame(alpha=0.05)
        if not np.isfinite(prediction.to_numpy()).all():
            raise ValueError('有限の予測確率と信頼区間を計算できませんでした。入力値を確認してください。')
        return prediction.rename(columns={
            'predicted': 'mean', 'se': 'mean_se', 'ci_lower': 'mean_ci_lower', 'ci_upper': 'mean_ci_upper',
        }).set_axis(frame.index)


class LogisticRegressionAnalyzer(_RegressionAnalyzer):
    """Fit unpenalized binary logistic regression on complete observations.

    Response labels are encoded in pandas category order after unused levels
    are removed. The second label is the modeled event.
    """

    def analyze(self) -> AnalysisOutput:
        from statsmodels.discrete.discrete_model import Logit
        from statsmodels.tools.sm_exceptions import PerfectSeparationError

        response = self.y.mask(self.y.isin([np.inf, -np.inf]))
        labels, design, X, Xc, interaction_columns = self._fit_design(response)
        categories = pd.Categorical(labels).remove_unused_categories()
        if len(categories.categories) != 2:
            raise ValueError('ロジスティック回帰には、欠損除外後の目的変数に2種類の値が必要です。')
        classes = tuple(categories.categories)
        y = pd.Series(categories.codes.astype(float), index=labels.index, name=labels.name)
        model = Logit(y, Xc, check_rank=False)
        model.raise_on_perfect_prediction = True
        try:
            with np.errstate(over='ignore', divide='ignore', invalid='ignore'):
                fitted = model.fit(disp=False, maxiter=100, warn_convergence=False)
        except PerfectSeparationError as exc:
            raise ValueError('目的変数が完全に分離しているため、回帰係数を推定できません。') from exc
        except np.linalg.LinAlgError as exc:
            raise ValueError('回帰係数を推定できません。目的変数の分離や説明変数の尺度を確認してください。') from exc
        if not fitted.mle_retvals['converged'] or not np.isfinite(fitted.bse).all() or not np.isfinite(fitted.llf):
            raise ValueError('回帰係数の推定が収束しません。目的変数の分離や説明変数の尺度を確認してください。')

        coefficients = self._coefficients(fitted, Xc)
        vif = coefficients['VIF']
        self.results = {
            'model': LogisticRegressionModel(fitted, design, list(X.columns), classes),
            'classes': classes,
            'design_matrix': X,
            'observed': y,
            'fitted_values': pd.Series(fitted.predict(), index=y.index),
            'residuals': fitted.resid_dev,
            'coefficients': coefficients,
            'summary': {
                'n': int(fitted.nobs),
                'log_likelihood': fitted.llf,
                'null_log_likelihood': fitted.llnull,
                'mcfadden_r_squared': fitted.prsquared,
                'aic': fitted.aic,
                'bic': fitted.bic,
            },
            'likelihood_ratio_test': {'chi2': fitted.llr, 'df': fitted.df_model, 'p': fitted.llr_pvalue},
            'high_vif': vif[vif >= VIF_THRESHOLD],
            'interaction_tests': self._interaction_tests(fitted, Xc, design.interactions, interaction_columns),
        }
        return AnalysisOutput(self.results)

    def _coefficients(self, fitted, Xc):
        # beta expresses the change in log odds per predictor standard deviation.
        beta = fitted.params * Xc.std(ddof=1)
        beta.iloc[0] = np.nan
        with np.errstate(over='ignore'):
            odds_ratio = np.exp(fitted.params)
            odds_ratio_ci = np.exp(fitted.conf_int(alpha=0.05))
        return pd.DataFrame({
            'b': fitted.params, 'SE': fitted.bse, 'beta': beta, 'z': fitted.tvalues, 'p': fitted.pvalues,
            'odds_ratio': odds_ratio, 'odds_ratio_ci_lower': odds_ratio_ci.iloc[:, 0],
            'odds_ratio_ci_upper': odds_ratio_ci.iloc[:, 1], 'VIF': self._vif(Xc),
        })

    @staticmethod
    def _interaction_tests(fitted, Xc, pairs, interaction_columns):
        tests = []
        for pair, columns in zip(pairs, interaction_columns):
            indices = [Xc.columns.get_loc(column) for column in columns]
            test = fitted.wald_test(np.eye(Xc.shape[1])[indices], scalar=True)
            tests.append({'variables': pair, 'column_count': len(indices),
                          'chi2': float(test.statistic), 'df': test.df_denom, 'p': float(test.pvalue)})
        return tests
