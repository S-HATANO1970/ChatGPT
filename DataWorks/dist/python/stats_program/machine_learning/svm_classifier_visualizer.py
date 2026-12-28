"""Visualize SVM classification in Python."""
from stats_program.base_classifier_visualizer import BaseClassifierVisualizer
from stats_program.svm_classifier_analyzer import SVMClassifierAnalyzer


class SVMClassifierVisualizer(BaseClassifierVisualizer):
    analyzer_type = SVMClassifierAnalyzer
    analysis_name = 'Classification using SVM'
