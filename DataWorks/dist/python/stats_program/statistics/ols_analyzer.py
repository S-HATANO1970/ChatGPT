"""Fit an ordinary least-squares regression and reuse its design for prediction."""
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from stats_program.analysis_output import AnalysisOutput
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.statistical_dataset import StatisticalDataset

MAX_OLS_FEATURES = 20
MAX_CATEGORIES = 50
MAX_MATRIX_CELLS = 1_000_000
VIF_THRESHOLD = 10


def _interaction_pairs(interactions, predictors):
    if not isinstance(interactions, list) or len(interactions) > MAX_OLS_FEATURES:
        raise ValueError('交互作用は2つの説明変数の組み合わせを指定してください（最大20組）。')
    pairs = []
    for pair in interactions:
        if (not isinstance(pair, list) or len(pair) != 2 or
                any(not isinstance(name, str) or name not in predictors for name in pair) or pair[0] == pair[1]):
            raise ValueError('交互作用には、選択済みの異なる説明変数を2つ指定してください。')
        canonical = sorted(pair, key=predictors.index)
        if canonical in pairs:
            raise ValueError('同じ交互作用を重複して指定できません。')
        pairs.append(canonical)
    return pairs


def _polynomial_degrees(degrees, squares, numeric):
    """Explicit degrees take precedence over the legacy square terms."""
    if (not isinstance(squares, (list, tuple)) or any(
            not isinstance(name, str) or name not in numeric for name in squares)
            or len(set(squares)) != len(squares)):
        raise ValueError('二乗項には、選択済みの量的変数を重複せずに指定してください。')
    if not isinstance(degrees, dict):
        raise ValueError('多項式の次数の指定が不正です。')
    powers = dict.fromkeys(squares, 2)
    for name, value in degrees.items():
        if name not in numeric:
            raise ValueError('次数は選択済みの量的説明変数に指定してください。')
        if isinstance(value, (bool, np.bool_)):
            raise ValueError(f'「{name}」の次数は整数で指定してください。')
        try:
            degree = int(value)
            if float(value) != degree or not 1 <= degree <= 5:
                raise ValueError()
        except (ValueError, TypeError, OverflowError) as exc:
            raise ValueError(f'「{name}」の次数は1〜5の整数で指定してください。') from exc
        powers[name] = degree
    return {name: degree for name, degree in powers.items() if degree > 1}


@dataclass
class OLSDesign:
    """Training settings shared by the fit and each prediction.

    The first level of each category is the reference level. Column names
    and order follow pandas dummy coding, followed by interactions and powers.
    """

    predictors: list[str]
    category_levels: dict[str, pd.Index]
    centers: dict[str, float]
    interactions: list[list[str]]
    degrees: dict[str, int]
    cumulative: tuple = ()

    def transform(self, frame):
        """Return the design without its intercept and the columns of each interaction."""
        data = frame[self.predictors].copy()
        for name, levels in self.category_levels.items():
            data[name] = pd.Categorical(data[name], categories=levels)
            if data[name].isna().any():
                raise ValueError(f'「{name}」は学習時に含まれるカテゴリから選択してください。')

        X = pd.get_dummies(data, columns=list(self.category_levels), drop_first=True, dtype=float).astype(float)
        if not X.columns.is_unique:
            raise ValueError('ダミー変数化後の列名が重複しています。変数名・カテゴリ名を変更してください。')
        for name in self.cumulative:
            original = pd.get_dummies(data[name], prefix=name, drop_first=True).columns
            columns = self._main_effect_columns(data, name)
            X[original] = X[original].iloc[:, ::-1].cumsum(axis=1).iloc[:, ::-1]
            X.rename(columns=dict(zip(original, columns)), inplace=True)
            if not X.columns.is_unique:
                raise ValueError('累積ダミー列の名前が重複しています。')
        for name, mean in self.centers.items():
            with np.errstate(over='ignore', invalid='ignore'):
                X[name] = X[name] - mean
            if not np.isfinite(X[name].to_numpy()).all():
                raise ValueError('平均中心化した値が数値の範囲を超えました。変数の単位を見直してください。')

        terms = []
        for a, b in self.interactions:
            left_columns = self._main_effect_columns(data, a)
            right_columns = self._main_effect_columns(data, b)
            columns = []
            for left in left_columns:
                for right in right_columns:
                    label = f'({left}) × ({right})'
                    if label in X.columns:
                        raise ValueError('交互作用・二乗項の列名が既存の列名と重複します。変数名・カテゴリ名を変更してください。')
                    with np.errstate(over='ignore', invalid='ignore'):
                        product = X[left] * X[right]
                    if not np.isfinite(product.to_numpy()).all():
                        raise ValueError('交互作用・二乗項が数値の範囲を超えました。量的変数の単位・大きさを見直してください。')
                    X[label] = product
                    columns.append(label)
            terms.append(columns)

        for name, degree in self.degrees.items():
            for exponent in range(2, degree + 1):
                label = f'({name})' + {2: '²', 3: '³', 4: '⁴', 5: '⁵'}[exponent]
                if label in X.columns:
                    raise ValueError('多項式の列名が既存の列名と重複します。変数名を変更してください。')
                with np.errstate(over='ignore', invalid='ignore'):
                    power = X[name] ** exponent
                if not np.isfinite(power.to_numpy()).all():
                    raise ValueError('多項式の値が数値の範囲を超えました。次数・変数の単位を見直してください。')
                X[label] = power
        return X, terms

    def _main_effect_columns(self, data, name):
        if name in self.cumulative:
            return [f'{name} ≥ {int(x)}' for x in self.category_levels[name][1:]]
        if name not in self.category_levels:
            return [name]
        return pd.get_dummies(data[name], prefix=name, drop_first=True).columns

    def prediction_matrix(self, frame, columns):
        """Validate observations and rebuild the fitted matrix with an intercept."""
        if frame.empty or not frame.columns.is_unique or any(name not in frame for name in self.predictors):
            raise ValueError('学習時と同じ説明変数すべてに値を指定してください。')
        data = frame[self.predictors].copy()
        for name in self.predictors:
            if name in self.category_levels:
                continue
            try:
                data[name] = data[name].astype(float)
            except (ValueError, TypeError, OverflowError) as exc:
                raise ValueError(f'「{name}」には数値を入力してください。') from exc
            if not np.isfinite(data[name].to_numpy()).all():
                raise ValueError(f'「{name}」には有限の数値を入力してください。')
        X, _ = self.transform(data)
        return np.column_stack([np.ones(len(X)), X[columns].to_numpy()])


@dataclass
class OLSModel:
    """Fitted statsmodels result and the design needed for new observations."""

    fitted: Any
    design: OLSDesign
    columns: list[str]

    def predict(self, frame: pd.DataFrame) -> pd.DataFrame:
        """Return predictions and 95% intervals in the statsmodels summary format."""
        matrix = self.design.prediction_matrix(frame, self.columns)
        prediction = self.fitted.get_prediction(matrix).summary_frame(alpha=0.05)
        if not np.isfinite(prediction['mean']).all():
            raise ValueError('有限の予測値を計算できませんでした。入力値を確認してください。')
        return prediction.set_axis(frame.index)


class _RegressionAnalyzer(BaseAnalyzer):
    """Prepare and diagnose the design shared by statistical regression models."""

    def __init__(self, dataset: StatisticalDataset, *, categorical=None,
                 interactions=(), degrees=None, squares=(), center_numeric=False, ordinal_modes=None):
        predictors = dataset.explanatory_names
        if not dataset.response_name or not predictors or dataset.response_name in predictors or len(set(predictors)) != len(predictors):
            raise ValueError('目的変数と、重複しない説明変数を1つ以上指定してください。')
        super().__init__(dataset)
        self.categorical = (list(self.X.select_dtypes(exclude=['number', 'bool']).columns)
                            if categorical is None else list(categorical))
        if len(set(self.categorical)) != len(self.categorical) or any(name not in predictors for name in self.categorical):
            raise ValueError('質的変数には、選択済みの説明変数を重複せずに指定してください。')
        self.interactions = [] if isinstance(interactions, tuple) and not interactions else interactions
        self.ordinal_modes = ordinal_modes or {}
        for name, mode in self.ordinal_modes.items():
            if name not in predictors or mode not in ('numeric', 'dummy', 'cumulative') or name in self.categorical:
                raise ValueError('順序尺度の説明変数または処理方法が不正です。')
            if self.X[name].nunique() < 2:
                raise ValueError(f'「{name}」の値が一定です。説明変数から外してください。')
            if mode != 'numeric':
                self.categorical.append(name)
        self.degrees = {} if degrees is None else degrees
        self.squares = squares
        self.center_numeric = center_numeric

    def _prepare_design(self, y):
        data = self.X.copy()
        numeric = [name for name in self.Xnames if name not in self.categorical]
        data[numeric] = data[numeric].astype(float)
        valid = y.notna() & np.isfinite(data[numeric]).all(axis=1)
        y, data = y[valid], data[valid]
        if data.empty:
            raise ValueError('欠損行・無限値を除外すると有効なデータがありません。')

        levels = {name: pd.Categorical(data[name]).categories for name in self.Xnames if name in self.categorical}
        for name, categories in levels.items():
            if len(categories) > MAX_CATEGORIES:
                raise ValueError(f'「{name}」のカテゴリ数は{MAX_CATEGORIES}以下にしてください。')
        widths = {name: max(0, len(levels[name]) - 1) if name in levels else 1 for name in self.Xnames}
        width = sum(widths.values())
        if width > MAX_OLS_FEATURES:
            raise ValueError(f'ダミー変数化後の説明変数は{MAX_OLS_FEATURES}列以下にしてください（現在{width}列）。')
        if len(data) * max(1, width) > MAX_MATRIX_CELLS:
            raise ValueError('ダミー変数化後のデータが100万セルを超えます。行数・説明変数を減らしてください。')

        pairs = _interaction_pairs(self.interactions, self.Xnames)
        degrees = _polynomial_degrees(self.degrees, self.squares, numeric)
        if any(widths[a] == 0 or widths[b] == 0 for a, b in pairs):
            raise ValueError('交互作用に指定する質的変数には、欠損除外後に2種類以上のカテゴリが必要です。')
        width += sum(widths[a] * widths[b] for a, b in pairs) + sum(degree - 1 for degree in degrees.values())
        if width > MAX_OLS_FEATURES:
            raise ValueError(f'交互作用・多項式・ダミー変数化後の説明変数は{MAX_OLS_FEATURES}列以下にしてください（現在{width}列）。')
        if len(data) * max(1, width) > MAX_MATRIX_CELLS:
            raise ValueError('交互作用・多項式の展開後のデータが100万セルを超えます。行数・説明変数を減らしてください。')

        centers = {}
        if self.center_numeric:
            for name in numeric:
                values = data[name].to_numpy(dtype=float)
                # Scale before taking the mean to avoid overflowing the sum.
                scale = np.max(np.abs(values))
                centers[name] = float(np.mean(values / scale) * scale) if scale else 0.0
        cumulative = tuple(n for n, mode in self.ordinal_modes.items() if mode == 'cumulative')
        return y, data, OLSDesign(list(self.Xnames), levels, centers, pairs, degrees, cumulative)

    def _fit_design(self, response):
        y, data, design = self._prepare_design(response)
        X, interaction_columns = design.transform(data)
        constants = [name for name in X if X[name].nunique() < 2]
        if constants:
            raise ValueError('値が一定の説明変数があります：' + '、'.join(constants))
        intercept = 'const'
        while intercept in X:
            intercept += '_'
        Xc = X.copy()
        Xc.insert(0, intercept, 1.0)
        if len(y) <= Xc.shape[1]:
            raise ValueError('ダミー変数化後の説明変数数に対してデータが不足しています。説明変数を減らしてください。')
        if np.linalg.matrix_rank(Xc.to_numpy()) < Xc.shape[1]:
            raise ValueError('説明変数に完全な線形従属があります。重複した変数などを除外してください。')
        return y, design, X, Xc, interaction_columns

    def correlation_matrix(self):
        """Compute the correlation of the fitted design columns and response on demand."""
        return pd.concat([self.results['design_matrix'], self.results['observed']], axis=1).corr()

    def predictor_pca_scores(self):
        """Project the fitted design to two axes when its PCA plot is requested."""
        from sklearn.decomposition import PCA
        from sklearn.preprocessing import StandardScaler

        standardized = StandardScaler().fit_transform(self.results['design_matrix'])
        return PCA(n_components=2).fit_transform(standardized)

    @staticmethod
    def _vif(Xc):
        from statsmodels.stats.outliers_influence import variance_inflation_factor

        matrix = Xc.to_numpy()
        return [np.nan] + [variance_inflation_factor(matrix, i) for i in range(1, Xc.shape[1])]


class OLSAnalyzer(_RegressionAnalyzer):
    """Fit OLS and return numerical tables and a model for later prediction."""

    def analyze(self) -> AnalysisOutput:
        import statsmodels.api as sm

        response = self.y.astype(float).where(lambda values: np.isfinite(values))
        y, design, X, Xc, interaction_columns = self._fit_design(response)
        if y.nunique() < 2:
            raise ValueError('目的変数の値が一定のため、回帰分析できません。')

        fitted = sm.OLS(y, Xc).fit()
        coefficients = self._coefficients(fitted, Xc, y)
        vif = coefficients['VIF']
        self.results = {
            'model': OLSModel(fitted, design, list(X.columns)),
            'design_matrix': X,
            'observed': y,
            'fitted_values': fitted.fittedvalues,
            'residuals': fitted.resid,
            'coefficients': coefficients,
            'summary': {'r': np.sqrt(fitted.rsquared), 'r_squared': fitted.rsquared,
                        'adjusted_r_squared': fitted.rsquared_adj,
                        'residual_standard_error': np.sqrt(fitted.mse_resid)},
            'anova': pd.DataFrame({
                'df': [fitted.df_model, fitted.df_resid, fitted.nobs - 1],
                'sum_sq': [fitted.ess, fitted.ssr, fitted.centered_tss],
                'mean_sq': [fitted.mse_model, fitted.mse_resid, np.nan],
                'f': [fitted.fvalue, np.nan, np.nan],
                'p': [fitted.f_pvalue, np.nan, np.nan],
            }, index=['regression', 'residual', 'total']),
            'high_vif': vif[vif >= VIF_THRESHOLD],
            'interaction_tests': self._interaction_tests(fitted, Xc, design.interactions, interaction_columns),
        }
        return AnalysisOutput(self.results)

    def _coefficients(self, fitted, Xc, y):
        beta = fitted.params * Xc.std(ddof=1) / y.std(ddof=1)
        beta.iloc[0] = np.nan
        return pd.DataFrame({'b': fitted.params, 'SE': fitted.bse, 'beta': beta,
                             't': fitted.tvalues, 'p': fitted.pvalues, 'VIF': self._vif(Xc)})

    @staticmethod
    def _interaction_tests(fitted, Xc, pairs, interaction_columns):
        tests = []
        for pair, columns in zip(pairs, interaction_columns):
            indices = [Xc.columns.get_loc(column) for column in columns]
            test = fitted.f_test(np.eye(Xc.shape[1])[indices])
            tests.append({'variables': pair, 'column_count': len(indices),
                          'f': np.asarray(test.fvalue).item(), 'df_num': test.df_num,
                          'df_denom': test.df_denom, 'p': np.asarray(test.pvalue).item()})
        return tests
