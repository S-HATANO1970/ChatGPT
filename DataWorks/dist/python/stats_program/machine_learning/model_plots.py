"""Coefficient, importance and tree plots shared by fitted model visualizers."""
from functools import partial

import numpy as np
import pandas as pd
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor


def model_plots(model, names):
    plots = []
    if hasattr(model, 'coef_'):
        coefficients = np.atleast_2d(model.coef_)
        classes = getattr(model, 'classes_', None)
        if classes is None or coefficients.shape[1] <= 40:
            for i, row in enumerate(coefficients):
                title = 'Model coefficients'
                if classes is not None:
                    title += f' ({classes[i] if len(coefficients) > 1 else classes[1]})'
                plots.append((title, partial(draw_coefficients, names=names, coefficients=row)))
    if hasattr(model, 'feature_importances_'):
        importance = pd.Series(model.feature_importances_, index=names).sort_values(ascending=False)
        plots.append(('Feature importance', partial(draw_importance, importance=importance)))
    if isinstance(model, (DecisionTreeClassifier, DecisionTreeRegressor)):
        plots.append(('Decision tree (first 3 levels)', partial(draw_tree, model=model, names=names)))
    return plots


def draw_coefficients(ax, color, *, names, coefficients):
    if len(names) > 40:
        ax.figure.set_figheight(.22 * len(names) + 1)
    ax.barh(range(len(names)), coefficients, color=color)
    ax.set_yticks(range(len(names)), names)


def draw_importance(ax, color, *, importance):
    top = importance.head(25).sort_values()
    ax.barh(range(len(top)), top, color=color)
    ax.set_yticks(range(len(top)), top.index)


def draw_tree(ax, color, *, model, names):
    from sklearn.tree import plot_tree

    classes = [str(value) for value in model.classes_] if hasattr(model, 'classes_') else None
    plot_tree(model, max_depth=2, feature_names=list(names), class_names=classes,
              filled=True, ax=ax, fontsize=7)
