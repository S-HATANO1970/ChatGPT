"""Common Matplotlib operations for figure creation and drawing."""
from inspect import signature

import numpy as np


def draw_figure(title, draw, *, figsize=None, layout='constrained'):
    import matplotlib.pyplot as plt

    figure = plt.figure(figsize=figsize, layout=layout)
    try:
        ax = figure.subplots()
        draw(ax)
        ax.set_title(title)
    except BaseException:
        plt.close(figure)
        raise
    return figure


def scatter(ax, x, y, xlabel, ylabel, color):
    ax.scatter(x, y, c=color, alpha=0.65, s=22)
    ax.set(xlabel=xlabel, ylabel=ylabel)
    ax.grid(alpha=0.15)


def boxplot(ax, values, labels):
    keyword = 'tick_labels' if 'tick_labels' in signature(ax.boxplot).parameters else 'labels'
    ax.boxplot(values, showmeans=True, **{keyword: labels})


def heatmap(ax, values, xlabels, ylabels, *, diverging=False):
    matrix = np.asarray(values)
    if diverging:
        limit = np.max(np.abs(matrix[np.isfinite(matrix)]), initial=0) or 1.0
        image = ax.imshow(matrix, aspect='auto', cmap='RdBu_r', vmin=-limit, vmax=limit)
    else:
        image = ax.imshow(matrix, aspect='auto', cmap='Blues')
    ax.figure.colorbar(image, ax=ax)
    ax.set_xticks(range(len(xlabels)), xlabels, rotation=45, ha='right')
    ax.set_yticks(range(len(ylabels)), ylabels)
    if matrix.size <= 100:
        for (i, j), value in np.ndenumerate(matrix):
            color = 'white' if diverging and abs(value) > 0.65 * limit else None
            ax.text(j, i, f'{value:.3g}', ha='center', va='center', color=color)
