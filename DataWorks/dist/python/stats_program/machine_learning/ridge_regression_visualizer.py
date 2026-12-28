from stats_program.linear_regression_ML_visualizer import LinearRegressionMLVisualizer
from stats_program.ridge_regression_analyzer import RidgeRegressionAnalyzer


class RidgeRegressionVisualizer(LinearRegressionMLVisualizer):
    analyzer_type = RidgeRegressionAnalyzer
    analysis_name = 'RidgeRegression'
