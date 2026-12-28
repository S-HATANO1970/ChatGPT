"""Construct the unfitted feature transformer shared by supervised models."""
import numpy as np
from sklearn.base import BaseEstimator, TransformerMixin


class OrderedFeatureEncoder(TransformerMixin, BaseEstimator):
    """Learn thresholds and empirical midranks strictly on training rows."""
    def __init__(self, mode):
        self.mode = mode

    def fit(self, X, y=None):
        self.levels_, counts = np.unique(np.asarray(X).ravel(), return_counts=True)
        if len(counts)<2 and self.mode=='cumulative':
            raise ValueError(f'「{X.columns[0]}」の学習データに累積ダミー化できる段階がありません。')
        self.ranks_ = counts.cumsum() - (counts-1)/2
        self.name_ = X.columns[0]
        return self

    def transform(self, X):
        values = np.asarray(X).ravel()
        if self.mode == 'cumulative':
            return (values[:, None] >= self.levels_[1:]).astype(float)
        scores = self.ranks_ if self.mode == 'rank' else np.arange(len(self.levels_))
        return np.interp(values, self.levels_, scores)[:, None]

    def get_feature_names_out(self, input_features=None):
        if self.mode == 'cumulative':
            return np.array([f'{self.name_} ≥ {int(x)}' for x in self.levels_[1:]], dtype=object)
        return np.array([self.name_], dtype=object)


def resolve_categorical_columns(frame, categorical):
    """Infer or validate categorical columns and return them in predictor order."""
    predictors = frame.columns
    if categorical is None:
        categorical = frame.select_dtypes(exclude=['number', 'bool']).columns
    categorical = list(categorical)
    if len(set(categorical)) != len(categorical) or any(name not in predictors for name in categorical):
        raise ValueError('質的変数には、選択済みの説明変数を重複せずに指定してください。')
    return [name for name in predictors if name in categorical]


def resolve_feature_options(frame, categorical, degrees):
    """Resolve predictor types and polynomial powers before building the pipeline."""
    predictors = frame.columns
    categorical = resolve_categorical_columns(frame, categorical)
    if degrees is None:
        return categorical, {}
    if not isinstance(degrees, dict):
        raise ValueError('多項式の次数の指定が不正です。')
    powers = {}
    for name, degree in degrees.items():
        if name not in predictors or name in categorical:
            raise ValueError('次数は選択済みの量的説明変数に指定してください。')
        if isinstance(degree, (bool, np.bool_)) or not isinstance(degree, (int, np.integer)) or not 1 <= degree <= 5:
            raise ValueError(f'「{name}」の次数は1〜5の整数で指定してください。')
        if degree > 1:
            powers[name] = degree
    return categorical, powers


def build_preprocessor(predictors, categorical, scale, degrees, ordinal_modes=None):
    from sklearn.compose import ColumnTransformer
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import OneHotEncoder, PolynomialFeatures, StandardScaler

    modes = {n:m for n,m in (ordinal_modes or {}).items() if m != 'numeric'}
    numeric = [name for name in predictors if name not in categorical and name not in modes]
    steps = []
    if degrees:
        for index, name in enumerate(numeric):
            degree = degrees.get(name, 1)
            transform = StandardScaler() if scale else 'passthrough'
            if degree > 1:
                powers = PolynomialFeatures(degree=degree, include_bias=False)
                transform = make_pipeline(powers, transform) if scale else powers
            steps.append((f'量的{index + 1}', transform, [name]))
    elif numeric:
        steps.append(('numeric', StandardScaler() if scale else 'passthrough', numeric))
    for i, (name, mode) in enumerate(modes.items()):
        if mode == 'onehot':
            encoder = OneHotEncoder(handle_unknown='ignore', sparse_output=False)
        elif mode in ('ordinal', 'rank', 'cumulative'):
            encoder = OrderedFeatureEncoder(mode)
            if scale and mode != 'cumulative':
                encoder = make_pipeline(encoder, StandardScaler())
        else:
            raise ValueError('順序尺度の変換方法が不正です。')
        steps.append((f'ordered{i}', encoder, [name]))
    if categorical:
        steps.append(('category', OneHotEncoder(handle_unknown='ignore', sparse_output=False), categorical))
    return ColumnTransformer(steps, verbose_feature_names_out=False)


def feature_names(preprocessor, degrees):
    try:
        return preprocessor.get_feature_names_out()
    except ValueError:
        if not degrees:
            raise
        # A generated power can share its name with an original column.
        preprocessor.verbose_feature_names_out = True
        return preprocessor.get_feature_names_out()
