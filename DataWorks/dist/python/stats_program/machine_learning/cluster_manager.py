from pathlib import Path

from stats_program.statistical_dataset import StatisticalDataset
from stats_program.cluster_analyzer import ClusterAnalyzer
from stats_program.cluster_visualizer import ClusterVisualizer

class ClusterManager:
    analyzer:ClusterAnalyzer
    visualizer:ClusterVisualizer
    def __init__(self, dataset: StatisticalDataset, random_state=None):
        self.dataset = dataset
        self.random_state = random_state
        self._initialize_pipeline()

    def _initialize_pipeline(self):
        seed = 0 if self.random_state is None else self.random_state
        self.analyzer = ClusterAnalyzer(self.dataset, random_state=seed)
        self.visualizer = ClusterVisualizer(self.analyzer)

    def set_analyze(self, n_clusters:int|None = None):
        self.analysis_output = self.analyzer.analyze(n_clusters=n_clusters)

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
