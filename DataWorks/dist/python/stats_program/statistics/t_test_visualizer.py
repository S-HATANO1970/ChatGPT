from stats_program.group_descriptive_visualizer import GroupDescriptiveVisualizer


class TTestVisualizer(GroupDescriptiveVisualizer):
    """Use the same means, box plots and overlaid histograms as ANOVA."""
    def __init__(self, analysis):
        super().__init__(analysis, report_style=True)
        self.analysis_name = 'Independent t tests by ' + analysis.Xnames[0]
