"""Data preparation shared by the correlation and rank-test analyzers."""
import numpy as np
import pandas as pd

from statistical_extensions import summarize_values


def quantitative(frame):
    if not frame.columns.is_unique or frame.select_dtypes(include='number', exclude='complex').shape != frame.shape:
        raise ValueError('重複しない量的変数を指定してください。')
    return frame.astype(float).replace([np.inf, -np.inf], np.nan)


def response_and_predictor(analyzer):
    if not analyzer.Yname or len(analyzer.X.columns) != 1 or analyzer.Yname in analyzer.X.columns:
        raise ValueError('目的変数と、異なる説明変数を1つ指定してください。')
    return pd.concat([analyzer.y, analyzer.X], axis=1)


def group_samples(analyzer):
    data = response_and_predictor(analyzer)
    target, group = data.columns
    data[target] = quantitative(data[[target]])[target]
    if pd.api.types.is_numeric_dtype(data[group]):
        data[group] = data[group].replace([np.inf, -np.inf], np.nan)
    data = data.dropna()
    return [(name, values.to_numpy(dtype=float))
            for name, values in data.groupby(group, observed=True, sort=True)[target]]


def group_descriptive(groups, group_name):
    return pd.DataFrame([summarize_values(values) for _, values in groups],
                        index=pd.Index([name for name, _ in groups], name=group_name))
