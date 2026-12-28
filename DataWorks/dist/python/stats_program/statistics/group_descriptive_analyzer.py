import numpy as np
import pandas as pd
from scipy.stats import f, f_oneway, studentized_range
from itertools import combinations
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.base_analyzer import BaseAnalyzer
from stats_program.analysis_output import AnalysisOutput


def student_anova_effect_size(samples):
    """Ordinary ANOVA F and eta squared (between / total sum of squares)."""
    k = len(samples)
    df_between = k - 1
    df_within = sum(len(sample) for sample in samples) - k
    if k < 2 or df_within <= 0 or any(len(sample) == 0 for sample in samples):
        raise ValueError("通常の分散分析の効果量には2群以上と正の誤差自由度が必要です。")
    statistic, p_value = f_oneway(*samples)
    grand_mean = np.mean(np.concatenate(samples))
    ss_between = sum(len(sample) * (np.mean(sample) - grand_mean)**2 for sample in samples)
    ss_total = sum(np.sum((np.asarray(sample) - grand_mean)**2) for sample in samples)
    eta2 = np.clip(ss_between / ss_total, 0, 1) if ss_total > 0 else np.nan
    return {"F-statistic": "∞" if np.isposinf(statistic) else float(statistic),
            "df1": df_between, "df2": df_within, "p-value": float(p_value), "eta2": float(eta2)}

def games_howell_comparisons(groups, alpha=0.05):
    """All pairwise comparisons with adjusted p values and simultaneous intervals.

    q = sqrt(2) * |mean(A)-mean(B)| / sqrt(var(A)/n(A)+var(B)/n(B)).
    The studentized-range distribution already adjusts for the family of pairs.
    """
    if not 0 < alpha < 1:
        raise ValueError("有意水準は0と1の間で指定してください。")
    summaries = []
    for name, values in groups:
        values = np.asarray(values, dtype=float)
        n = len(values)
        summaries.append((str(name), n, float(np.mean(values)) if n else np.nan,
                          float(np.var(values, ddof=1)) if n > 1 else np.nan))
    ci = f"{(1 - alpha) * 100:g}%CI"
    columns = ["群A", "群B", "平均差(A−B)", f"{ci}下限", f"{ci}上限",
               "調整済みp値", "判定", "n(A)", "n(B)", "平均(A)", "平均(B)",
               "標準誤差", "自由度", "q値"]
    rows = []
    k = len(summaries)
    critical_values = {}
    for a, b in combinations(summaries, 2):
        name_a, na, mean_a, var_a = a
        name_b, nb, mean_b, var_b = b
        diff = mean_a - mean_b
        se = df = q = p = lower = upper = np.nan
        judgement = "算出不可"
        if na >= 2 and nb >= 2 and np.isfinite(var_a) and np.isfinite(var_b):
            va, vb = var_a / na, var_b / nb
            variance = va + vb
            denominator = va**2 / (na - 1) + vb**2 / (nb - 1)
            if variance > 0 and denominator > 0:
                se = np.sqrt(variance)
                df = variance**2 / denominator
                q = np.sqrt(2.0) * abs(diff) / se
                p = float(np.clip(studentized_range.sf(q, k, df), 0.0, 1.0))
                if np.isfinite(p):
                    judgement = "有意差あり" if p < alpha else "有意差なし"
                    if df not in critical_values:
                        critical_values[df] = studentized_range.ppf(1 - alpha, k, df)
                    margin = critical_values[df] * (se / np.sqrt(2.0))
                    lower, upper = diff - margin, diff + margin
        rows.append([name_a, name_b, diff, lower, upper, p, judgement,
                     na, nb, mean_a, mean_b, se, df, q])
    return pd.DataFrame(rows, columns=columns)


class GroupDescriptiveAnalyzer(BaseAnalyzer):
    def __init__(self, dataset: StatisticalDataset):
        super().__init__(dataset)
        self.value:pd.Series = self.y
        self.group:pd.Series = StatisticalDataset.get_one_explanatory(self.X)

    def describe_groups(self):
        """Prepare group summaries even when a Welch test cannot be run."""
        grouped = self.value.groupby(self.group, observed=True)
        summary = grouped.agg(['count', 'mean', 'var', 'min', 'max', 'median'])
        groups = [(name, values.to_numpy()) for name, values in grouped]
        self.add_result('group_summary', summary)
        self.add_result('groups', groups)
        return summary, groups

    def analyze(self) -> AnalysisOutput:
        """
        記述統計分析を実行し、結果を返す
        """
        if 'group_summary' not in self.results:
            self.describe_groups()

        # グループごとの記述統計量の計算
        summary = pd.DataFrame({
            "N": self.value.groupby(self.group).count(),
            "mean": self.value.groupby(self.group).mean(),
            "var": self.value.groupby(self.group).var(),
            "min": self.value.groupby(self.group).min(),
            "max": self.value.groupby(self.group).max(),
            "median": self.value.groupby(self.group).median(),
            "Missing value": self.value.groupby(self.group).size() - self.value.groupby(self.group).count()
        })

        # 全体の統計量を追加
        summary.loc["Sum"] = [
            self.value.count(),
            self.value.mean(),
            self.value.var(),
            self.value.min(),
            self.value.max(),
            self.value.median(),
            len(self.value) - self.value.count()
        ]
        
        self.add_result("group_descriptive_summary", summary)

        # ANOVAの実行
        F, df1, df2, p_value, eta2 = self.__oneway_ANOVA()

        # ANOVA結果を追加
        anova_results = {
            "F-statistic": F,
            "df1": df1,
            "df2": df2,
            "p-value": p_value,
            "eta2": eta2
        }
        self.add_result("anova_results", anova_results)
        self.add_result("student_anova_results", self.student_anova_results)

        return AnalysisOutput(self.results)

    def __oneway_ANOVA(self):
        """
        Welchの分散分析の結果を返す
        """
        unique_groups = self.group.unique()
        x = [self.value[self.group == g].values for g in unique_groups]
        k = len(x)
        ni = np.array([len(y) for y in x])
        mi = np.array([np.mean(np.asarray(y)) for y in x])
        vi = np.array([np.var(np.asarray(y), ddof=1) for y in x])

        wi = ni / vi
        sum_wi = sum(wi)
        tmp = sum((1 - wi / sum_wi)**2 / (ni - 1)) / (k**2 - 1)
        m = sum(wi * mi) / sum_wi
        df1, df2 = k - 1, 1 / (3 * tmp)
        F = sum(wi * (mi - m)**2) / (df1 * (1 + 2 * (k - 2) * tmp))
        self.student_anova_results = student_anova_effect_size(x)
        eta2 = self.student_anova_results["eta2"]
        return F, df1, df2, f.sf(F, df1, df2), eta2

