"""Build Matplotlib figures from an analyzer's results."""
from abc import ABC, abstractmethod
from functools import partial

from stats_program.graph_output import GraphOutput
from stats_program.plot_helpers import draw_figure


class BaseVisualizer(ABC):
    analysis_name = ''

    def __init__(self, analysis, *, report_style=False):
        self.analysis = analysis
        self.report_style = report_style
        self.graphs = {}
        self.single_figure = True
        self._rendered_results = None

    def visualize(self, single_figure=True, *, color='tab:blue', font_family=None):
        """Draw all plots, combined or individually, and replace the previous figures."""
        from matplotlib import rc_context
        import matplotlib.pyplot as plt

        self.close()
        plots, legacy = self._plot_commands(color)
        output = GraphOutput({}, font_family=font_family)
        graphs = output.graph_dict
        try:
            with rc_context(output._font_settings()):
                if plots and single_figure:
                    if legacy:
                        figure = plt.figure(figsize=(6.4 * len(plots), 4.8))
                        name = self.analysis_name.replace(' ', '_')
                        rows, columns = 1, len(plots)
                    else:
                        rows = (len(plots) + 1) // 2
                        columns = 2
                        figure = plt.figure(figsize=(12, 4 * rows), layout='constrained')
                        name = self.analysis_name
                    graphs[name] = figure
                    axes = figure.subplots(rows, columns, squeeze=False)
                    for ax, (_, title, draw) in zip(axes.flat, plots):
                        draw(ax)
                        ax.set_title(title)
                    for ax in list(axes.flat)[len(plots):]:
                        ax.set_visible(False)
                    if legacy:
                        figure.tight_layout()
                else:
                    for name, title, draw in plots:
                        graphs[name] = self._draw_individual(title, draw, legacy=legacy)
        except BaseException:
            output.close()
            raise
        self.single_figure = single_figure
        self.graphs = graphs
        self._rendered_results = self.analysis.results
        return output

    def individual_plots(self, *, color='tab:blue', figsize=None):
        """Yield a title and a factory returning one GraphOutput for each plot."""
        plots, legacy = self._plot_commands(color)
        for name, title, draw in plots:
            yield title, partial(self._individual_output, name, title, draw, legacy=legacy, figsize=figsize)

    def _individual_output(self, name, title, draw, *, legacy, figsize):
        figure = self._draw_individual(title, draw, legacy=legacy, figsize=figsize)
        return GraphOutput({name: figure})

    @staticmethod
    def _draw_individual(title, draw, *, legacy, figsize=None):
        if legacy:
            return draw_figure(title, draw, figsize=figsize or (6.4, 4.8), layout=None)
        return draw_figure(title, draw, figsize=figsize)

    def _plot_commands(self, color):
        if not self.analysis.results:
            raise self.NotAnalyzedError('先に分析を実行してください。')
        specs = list(self._create_plots())
        legacy = bool(specs) and len(specs[0]) == 6
        if legacy:
            base = self.analysis_name.replace(' ', '_')
            plots = [(f'{base}_{i}', spec[4], partial(self._draw_legacy, spec=spec))
                     for i, spec in enumerate(specs, start=1)]
        else:
            plots = [(title, title, partial(draw, color=color)) for title, draw in specs]
        return plots, legacy

    @staticmethod
    def _draw_legacy(ax, spec):
        draw, decorate, xlabel, ylabel, _, grid = spec
        draw(ax)
        if decorate:
            decorate(ax)
        ax.set(xlabel=xlabel, ylabel=ylabel)
        if grid:
            ax.grid(True)

    def get_graph_dict(self):
        """Return figures for the current results, drawing them on first access."""
        if self._rendered_results is not self.analysis.results:
            self.visualize(single_figure=self.single_figure)
        return self.graphs

    def close(self):
        """Close figures from the last visualize call."""
        if self.graphs:
            GraphOutput(self.graphs).close()
        self.graphs = {}
        self._rendered_results = None

    @abstractmethod
    def _create_plots(self):
        """Return (title, draw(ax, color)) pairs or legacy six-field plot definitions."""

    class NotAnalyzedError(ValueError):
        pass
