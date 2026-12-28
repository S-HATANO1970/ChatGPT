"""Type names used by the legacy six-field plot definitions."""
from collections.abc import Callable

from matplotlib.axes import Axes

from stats_program.crosstab_analyzer import CrosstabAnalyzer as HasCrosstabAnalysisResults
from stats_program.descriptive_analyzer import DescriptiveAnalyzer as HasDescriptiveAnalysisResults
from stats_program.group_descriptive_analyzer import GroupDescriptiveAnalyzer as HasGroupDescriptiveAnalysisResults

PlotCallback = Callable[[Axes], None]
PlotTupleType = tuple[PlotCallback, PlotCallback | None, str, str, str, bool]
