from stats_program.knn_regressor_analyzer import KNNRegressorAnalyzer
from stats_program.regression_visualizer import RegressionVisualizer


class KNNRegressorVisualizer(RegressionVisualizer):
    analyzer_type = KNNRegressorAnalyzer
    analysis_name = 'KNNRegression'
