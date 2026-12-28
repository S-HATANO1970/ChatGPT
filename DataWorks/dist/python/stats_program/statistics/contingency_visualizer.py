"""Shared plots for fitted contingency tables. Figure titles double as file names."""
from functools import partial

import numpy as np
from matplotlib.patches import Rectangle
from matplotlib.colors import Normalize
from matplotlib.cm import ScalarMappable

from .base_visualizer import BaseVisualizer


def _comparison(ax, color, frame):
    y = np.arange(len(frame))
    for offset, key, ink in [(-.17, 'AIC', color), (.17, 'BIC', '#d97706')]:
        ax.barh(y+offset, frame[key], height=.31, color=ink, label=key)
    ax.set_yticks(y, frame.index)
    ax.invert_yaxis()
    ax.set_xlabel('Information criterion (lower is better)')
    ax.legend(loc='lower left', bbox_to_anchor=(0, 1.09), ncol=2, frameon=False)


def _matrix(ax, color, frame, limit, kind, layer=''):
    a = frame.to_numpy()
    rows, cols = frame.index, frame.columns
    if kind == 'odds':
        # Label cells with raw ratios, but give reciprocal odds opposite colors.
        with np.errstate(divide='ignore', invalid='ignore'):
            a = np.log(a)
        rows, cols = [[f'{x} → {y}' for x, y in zip(idx, idx[1:])] for idx in layer]
        layer = ''
    diverging = kind != 'counts'
    image = ax.imshow(np.ma.masked_invalid(a), aspect='auto',
                      cmap='RdBu_r' if diverging else 'Blues',
                      vmin=-limit if diverging else 0, vmax=limit)
    ax.set_facecolor('#d1d5db')
    bar = ax.figure.colorbar(image, ax=ax)
    if kind == 'odds':
        bar.set_label('log(odds ratio) · gray = zero or undefined')
    ax.set_xticks(range(len(cols)), list(map(str, cols)), rotation=45, ha='right')
    ax.set_yticks(range(len(rows)), list(map(str, rows)))
    ax.set(xlabel=str(frame.columns.name) + layer, ylabel=str(frame.index.name))
    if a.size <= 100:
        for (i, j), v in np.ndenumerate(a):
            raw = frame.iat[i, j]
            label = '—' if np.isnan(raw) else f'{raw:.3g}'
            ink = 'white' if np.isfinite(v) and abs(v) > .65*limit else '#111827'
            ax.text(j, i, label, ha='center', va='center', color=ink, fontsize=9)


def _scatter(ax, color, observed, fitted, limit):
    ax.plot([0, limit], [0, limit], '--', color='0.5', lw=1)
    ax.scatter(observed.to_numpy().ravel(), fitted.to_numpy().ravel(), color=color, alpha=.7)
    ax.set(xlabel='Observed count', ylabel='Expected count', aspect='equal')


def _mosaic(ax, color, observed, residuals, limit, layer):
    scale = ScalarMappable(norm=Normalize(-limit, limit), cmap='RdBu_r')
    x, ticks, names = 0., [], []
    n = observed.to_numpy()
    for i, row in enumerate(n):
        if not row.sum():
            continue
        width = row.sum()/n.sum()
        ticks.append(x+width/2)
        names.append(str(observed.index[i]))
        y = 0.
        for j, height in enumerate(row/row.sum()):
            ink = scale.to_rgba(residuals.iat[i, j])
            ax.add_patch(Rectangle((x,y), width, height, facecolor=ink, edgecolor='white'))
            if width > .09 and height > .08:
                ax.text(x+width/2, y+height/2, str(observed.columns[j]), ha='center',
                        va='center', fontsize=8, color='white' if max(ink[:3]) < .75 else 'black')
            y += height
        x += width
    ax.set_xticks(ticks, names, rotation=40, ha='right')
    ax.set(xlabel=str(observed.index.name)+layer, ylabel=f'{observed.columns.name} proportion')
    ax.figure.colorbar(scale, ax=ax, label='Pearson residual')


class ContingencyVisualizer(BaseVisualizer):
    """Select models by result key. Set details=True to add scatter, mosaic and odds plots."""
    def __init__(self, analysis, *, report_style=False, models=None, details=False):
        super().__init__(analysis, report_style=report_style)
        self.models = [models] if isinstance(models, str) else (None if models is None else list(models))
        self.details = details

    def _create_plots(self):
        results = self.analysis.results
        summary = results['model_comparison']
        keys = list(summary.index if self.models is None else self.models)
        if not keys or len(set(keys)) != len(keys) or not set(keys) <= set(summary.index):
            raise ValueError('Select distinct fitted models.')
        keys = [key for key in keys if results[key]['converged']]
        if not keys:
            return
        yield 'Model comparison', partial(_comparison, frame=summary.loc[keys])
        obs = results['observed_counts']
        fits = [results[key] for key in keys]
        maximum = max([obs.to_numpy().max()] + [f['expected_counts'].to_numpy().max() for f in fits])
        limits = {name: max(abs(f[name].to_numpy()).max() for f in fits if name in f) or 1.
                  for name in ('pearson_residuals', 'adj_residuals') if any(name in f for f in fits)}
        layered = obs.index.nlevels == 2
        layers = obs.index.get_level_values(0).unique() if layered else [None]
        for number, level in enumerate(layers, 1):
            suffix = f' - layer {number}' if layered else ''
            layer = f'   ({obs.index.names[0]} = {level})' if layered else ''
            actual = obs.xs(level) if layered else obs
            yield 'Observed counts'+suffix, partial(_matrix, frame=actual, limit=maximum,
                                                     kind='counts', layer=layer)
            for key, fit in zip(keys, fits):
                prefix = key + suffix + ' - '
                expected = fit['expected_counts']
                if layered:
                    expected = expected.xs(level)
                yield prefix+'Expected counts', partial(_matrix, frame=expected, limit=maximum,
                                                        kind='counts', layer=layer)
                for name, title in [('pearson_residuals','Pearson residuals'),
                                    ('adj_residuals','Adjusted residuals')]:
                    if name in fit:
                        frame = fit[name].xs(level) if layered else fit[name]
                        yield prefix+title, partial(_matrix, frame=frame, limit=limits[name],
                                                    kind='residual', layer=layer)
                if self.details:
                    yield prefix+'Observed vs expected', partial(_scatter, observed=actual,
                                                               fitted=expected, limit=maximum)
                    pearson = fit['pearson_residuals']
                    yield prefix+'Mosaic', partial(_mosaic, observed=actual,
                        residuals=pearson.xs(level) if layered else pearson,
                        limit=limits['pearson_residuals'], layer=layer)
        if self.details and not layered:
            odds = [('Observed', fits[0]['observed_local_odds_ratios'])]
            odds.extend((key, f['fitted_local_odds_ratios']) for key, f in zip(keys, fits))
            with np.errstate(divide='ignore', invalid='ignore'):
                values = np.log(np.stack([frame.to_numpy() for _, frame in odds]))
            limit = np.max(abs(values[np.isfinite(values)]), initial=0) or 1.
            for key, frame in odds:
                yield key+' - Local odds ratios', partial(_matrix, frame=frame, limit=limit,
                                                         kind='odds', layer=(obs.index, obs.columns))
