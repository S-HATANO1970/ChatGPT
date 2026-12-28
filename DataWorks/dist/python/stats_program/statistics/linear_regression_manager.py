from pathlib import Path

from stats_program.statistical_dataset import StatisticalDataset
from stats_program.ols_analyzer import OLSAnalyzer
from stats_program.ols_visualizer import OLSVisualizer

class LinearRegressionManager:
    analyzer: OLSAnalyzer
    visualizer: OLSVisualizer
    def __init__(self, dataset: StatisticalDataset):
        self.dataset = dataset
        self._initialize_pipeline()

    def _initialize_pipeline(self):
        self.analyzer = OLSAnalyzer(self.dataset)
        self.visualizer = OLSVisualizer(self.analyzer)

    def set_analyze(self):
        self.analysis_output = self.analyzer.analyze()

    def summarize(self, graph_enabled: bool = True, single_figure: bool =True, save: bool = False, save_dir: str = "result/"):
        if not hasattr(self, "analysis_output") :
            raise RuntimeError("Analysis has not been performed yet. Please call set_analyze() before summarizing.") 
        self.analysis_output.print_results()
        if graph_enabled:
            graph_output = self.visualizer.visualize(single_figure=single_figure)
            graph_output.show_graphs()
            if save:
                graph_output.save_graphs(save_dir)

        if save:
            Path(save_dir).mkdir(parents=True, exist_ok=True)
            self.analysis_output.save_results(save_dir)
