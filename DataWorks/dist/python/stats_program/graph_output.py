"""Display or save Matplotlib figures from a Python analysis."""
from pathlib import Path


class GraphOutput:
    def __init__(self, graph_dict, *, font_family=None):
        self.graph_dict = dict(graph_dict)
        self.font_family = font_family

    def show_graphs(self):
        from matplotlib import rc_context
        import matplotlib.pyplot as plt

        with rc_context(self._font_settings()):
            plt.show()

    def save_graphs(self, output_dir):
        from matplotlib import rc_context

        directory = Path(output_dir)
        directory.mkdir(parents=True, exist_ok=True)
        with rc_context(self._font_settings()):
            for name, figure in self.graph_dict.items():
                figure.savefig(directory / f'{name}.png', bbox_inches='tight')

    def close(self):
        """Release the pyplot managers for the figures in this output."""
        import matplotlib.pyplot as plt

        for figure in self.graph_dict.values():
            plt.close(figure)

    def _font_settings(self):
        return {} if self.font_family is None else {'font.family': self.font_family}
