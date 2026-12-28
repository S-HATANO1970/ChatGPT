"""Shared positional splits. No model or preprocessing fit is performed here."""
from math import ceil, isfinite
import numpy as np
from sklearn.model_selection import KFold, StratifiedKFold, train_test_split


class SplitPlan:
    def __init__(self, y, classification, ordered, seed, fraction, folds, repeats, stratified):
        self.index = y.index.copy()
        self.warnings = []
        self.parts = []
        n = len(y)
        levels = set(y.unique()) if classification else set()
        counts = y.value_counts() if classification else None
        if classification:
            counts = counts[counts > 0]
        if folds is None:
            if not isfinite(fraction) or not 0 < fraction < 1:
                raise ValueError('テストデータの割合は0より大きく1より小さくしてください。')
            t = ceil(n * fraction)
            if classification:
                if stratified and (len(levels)<2 or counts.min()<2 or min(t,n-t)<len(levels)):
                    raise ValueError('層化分割には各カテゴリ2件以上と、学習・テストの両方に全カテゴリを含められる件数が必要です。層化なし、または通常のKFoldを検討してください。')
            elif min(t,n-t)<2 or y.nunique()<2:
                raise ValueError('回帰の学習・評価には学習・テストとも2件以上と、変化のある目的変数が必要です。')
            train, valid = train_test_split(np.arange(n), test_size=fraction, random_state=seed,
                                            stratify=y if classification and stratified else None)
            self.parts.append((1,1,train,valid))
        else:
            if classification:
                if len(levels)<2:
                    raise ValueError('分類には2カテゴリ以上が必要です。')
                if stratified and counts.min()<folds:
                    raise ValueError(f'層化交差検証には各カテゴリに分割数以上の件数が必要です。最小カテゴリは{counts.min()}件です。分割数を減らすか、分割方法で「通常のKFold」を選んでください。')
                if folds>n:
                    raise ValueError('分割数は有効件数以下にしてください。')
            elif n<2*folds or y.nunique()<2:
                raise ValueError('回帰の交差検証には各検証データに2件以上と、変化のある目的変数が必要です。分割数を減らしてください。')
            rng = np.random.RandomState(seed)
            splitter = StratifiedKFold if classification and stratified else KFold
            for repeat in range(1,repeats+1):
                cv = splitter(n_splits=folds, shuffle=True, random_state=rng)
                for fold,(train,valid) in enumerate(cv.split(y,y),1):
                    self.parts.append((repeat,fold,train,valid))

        if not classification:
            return
        for repeat,fold,train,valid in self.parts:
            prefix = f'反復{repeat}・分割{fold}：' if folds else ''
            training = set(y.iloc[train].unique())
            missing = levels-training
            if ordered and missing:
                raise ValueError(prefix+'順序分類の学習データには全段階が必要です。欠けている段階：'+
                                 '、'.join(str(int(x)) for x in sorted(missing))+'。割合・シード・層化設定を見直してください。')
            if len(training)<2:
                raise ValueError(prefix+'学習データが1カテゴリだけです。学習には2カテゴリ以上が必要です。')
            if missing:
                self.warnings.append(prefix+'学習にないカテゴリは予測できません。')
            absent = levels-set(y.iloc[valid].unique())
            if absent:
                names = '、'.join(str(int(x)) if ordered else str(x) for x in sorted(absent))
                side = '検証' if folds else 'テスト'
                unit = '段階' if ordered else 'カテゴリ'
                self.warnings.append(f'{prefix}{side}データにない{unit}：{names}。この{unit}の実測例に対する予測精度は確認できません。')


# One bounded entry in the serial Python worker. Equality includes original row
# indices and target values. Unseeded standalone calls must always resample.
_last = None


def get_plan(y, classification, ordered, seed, fraction=None, folds=None, repeats=1,
             stratified=True, scope=None):
    global _last
    key = (classification, ordered, seed, fraction, folds, repeats, stratified, scope)
    if seed is not None and scope is not None and _last is not None:
        previous, series, plan = _last
        if previous == key and series.equals(y):
            return plan
    plan = SplitPlan(y, classification, ordered, seed, fraction, folds, repeats, stratified)
    if scope is not None and seed is not None:
        _last = key, y.copy(), plan
    return plan


def holdout(X, y, analyzer, classification):
    plan = getattr(analyzer, 'split_plan', None)
    if plan is None:
        plan = get_plan(y, classification, getattr(analyzer,'ordered_target',False),
                        analyzer.random_state, fraction=analyzer.test_size)
    if not plan.index.equals(X.index) or not plan.index.equals(y.index):
        raise ValueError('分割計画と分析対象の行が一致しません。')
    analyzer.split_warnings = plan.warnings
    _,_,train,valid = plan.parts[0]
    return X.iloc[train], X.iloc[valid], y.iloc[train], y.iloc[valid]


def describe_plan(plan, y, classification, rows, repeats):
    """Only send validation membership per repeat, not K copies of training rows."""
    positions = y.index.to_numpy()
    membership = np.full((repeats,rows), -1, dtype=np.int16)
    membership[:,positions] = 0
    summary = []
    for repeat,fold,train,valid in plan.parts:
        membership[repeat-1,positions[valid]] = fold
        a,b = y.iloc[train],y.iloc[valid]
        part = dict(repeat=repeat, fold=fold, train=len(a), valid=len(b))
        if classification:
            counts = a.value_counts()
            tied = counts[counts==counts.max()].index
            mode = a.sort_index().loc[lambda values: values.isin(tied)].iloc[0]
            part.update(mode=mode, accuracy=float((b==mode).mean()))
        else:
            mean,median = a.mean(),a.median()
            part.update(mean=mean, median=median, rmse=np.sqrt(((b-mean)**2).mean()),
                        mae=(b-median).abs().mean())
        summary.append(part)
    return dict(membership=membership, parts=summary, warnings=plan.warnings)
