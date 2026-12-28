"""Plots for two-way and stratified log-linear models."""
from .contingency_visualizer import ContingencyVisualizer
from .loglinear_analyzer import LogLinearAnalyzer


class LogLinearVisualizer(ContingencyVisualizer):
    """Use models=['[AC][BC]'] to restrict plots, details=True for extra diagnostics."""
    analysis_name = 'Log-linear models'

    def __init__(self, analysis, *, report_style=False, models=None, details=False):
        if not isinstance(analysis, LogLinearAnalyzer):
            raise TypeError('Expected LogLinearAnalyzer.')
        super().__init__(analysis, report_style=report_style, models=models, details=details)
