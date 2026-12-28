"""Fold-local preprocessing, validation scores and final refit for supervised ML."""
import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, precision_recall_fscore_support
from stats_program.split_plan import get_plan
from sklearn.pipeline import Pipeline

from stats_program.ml_preprocessing import build_preprocessor, feature_names


def classification_scores(model, X, y, predicted, levels):
    precision, recall, f1, _ = precision_recall_fscore_support(
        y, predicted, average='macro', zero_division=0)
    scores = {'正解率': accuracy_score(y, predicted), '適合率（macro）': precision,
              '再現率（macro）': recall, 'F1（macro）': f1}
    if levels is not None:
        from stats_program.ordinal_classifier_analyzer import OrdinalClassifierAnalyzer
        indices = np.searchsorted(levels, pd.to_numeric(model.classes_))
        probs = np.zeros((len(y), len(levels)))
        probs[:, indices] = model.predict_proba(X)
        extra, _ = OrdinalClassifierAnalyzer.evaluate(
            pd.to_numeric(y), probs, levels, pd.to_numeric(predicted))
        scores.update(extra)
    return scores


def validate_and_refit(analyzer, X, y, categorical, scale, degrees, modes,
                       classification, ordinal, folds, repeats, seed, stratified=True):
    levels = np.sort(pd.to_numeric(y.unique())) if classification and ordinal else None
    plan = getattr(analyzer, 'split_plan', None)
    if plan is None:
        plan = get_plan(y, classification, getattr(analyzer, 'ordered_target', False), seed,
                        folds=folds, repeats=repeats, stratified=stratified)
    if not plan.index.equals(X.index) or not plan.index.equals(y.index):
        raise ValueError('分割計画と分析対象の行が一致しません。')

    def fit(train_x, train_y):
        prep = build_preprocessor(list(X.columns), categorical, scale, degrees, modes)
        pipeline = Pipeline([('preprocessor', prep), ('model', analyzer._create_model())])
        return pipeline.fit(train_x, train_y)

    samples = []
    records, sizes, unseen = [], [], set()
    for repeat, fold, train, valid in plan.parts:
        x_train, x_valid = X.iloc[train], X.iloc[valid]
        y_train, actual = y.iloc[train], y.iloc[valid]
        unseen.update(n for n in categorical if not x_valid[n].isin(x_train[n]).all())
        try:
            if classification and y_train.nunique() < 2:
                raise ValueError('学習データが1カテゴリだけです。各分割で学習できるようにデータを追加してください。')
            model = fit(x_train, y_train)
            predicted = model.predict(x_valid)
            if classification:
                scores = classification_scores(model, x_valid, actual, predicted, levels)
            else:
                scores = analyzer._evaluate(actual, predicted)
                if actual.nunique() < 2:
                    scores['R²'] = np.nan
            samples.append(model_effects(model, degrees))
            del model
        except (ValueError, np.linalg.LinAlgError) as error:
            raise ValueError(f'反復{repeat}・分割{fold}で評価できません。{error}') from error
        records.append(scores)
        sizes.append([repeat, fold, len(train), len(valid)])
    values = pd.DataFrame(records).replace([np.inf, -np.inf], np.nan)
    summary = pd.DataFrame({'平均値': values.mean(), '標準偏差': values.std(ddof=1),
                            '有効回数': values.count()}).rename_axis('評価指標')
    details = pd.DataFrame(sizes, columns=['反復', '分割', '学習件数', '検証件数'])
    return summary, pd.concat([details, values], axis=1), fit(X, y), sorted(unseen), samples


def boxplots(values):
    import matplotlib.pyplot as plt
    from stats_program.graph_output import GraphOutput
    cols = min(3, len(values.columns))
    rows = (len(values.columns)+cols-1)//cols
    fig, axes = plt.subplots(rows, cols, figsize=(10, 2.35*rows), squeeze=False,
                             layout='constrained')
    for ax, (name, series) in zip(axes.flat, values.items()):
        data = series.dropna().to_numpy()
        ax.set_title(name, fontsize=11)
        if len(data):
            ax.boxplot(data, vert=False, widths=.48, patch_artist=True,
                       boxprops=dict(facecolor='#a7e6c4', edgecolor='#16834a'),
                       medianprops=dict(color='#113c32', linewidth=2),
                       showmeans=True, meanprops=dict(marker='D', markerfacecolor='#2563eb',
                                                     markeredgecolor='white', markersize=6))
            ax.grid(axis='x', alpha=.22)
            ax.tick_params(labelsize=8)
            ax.ticklabel_format(axis='x', useOffset=False)
        else:
            ax.text(.5, .5, '算出不可', ha='center', va='center')
        ax.set_yticks([])
    for ax in list(axes.flat)[len(values.columns):]:
        ax.remove()
    return GraphOutput({'交差検証': fig})


def model_effects(pipeline, degrees):
    """Keep only fitted feature statistics, never the individual fold models."""
    model = pipeline.named_steps['model']
    names = feature_names(pipeline.named_steps['preprocessor'], degrees)
    if getattr(model, 'link', None):
        keep = model.keep_
        return {'': pd.Series(model.fit_.params[:len(keep)], index=names[keep])}
    if hasattr(model, 'models_'):
        models = [(f'{level} 超', child)
                  for level, child in zip(model.classes_, model.models_)]
    else:
        models = [('', model)]
    groups = {}
    for label, fitted in models:
        if hasattr(fitted, 'feature_importances_'):
            groups[label] = pd.Series(fitted.feature_importances_, index=names)
        elif hasattr(fitted, 'coef_'):
            rows = np.atleast_2d(fitted.coef_)
            classes = getattr(fitted, 'classes_', None)
            for i, row in enumerate(rows):
                group = label
                if not label and classes is not None:
                    group = (f'{classes[1]}（対 {classes[0]}）' if len(rows) == 1
                             else f'クラス {classes[i]}')
                groups[group] = pd.Series(row, index=names)
    return groups


def effect_summary(pipeline, degrees, samples, importance):
    final = model_effects(pipeline, degrees)
    if not final:
        return None
    model = pipeline.named_steps['model']
    metric = '変数重要度' if importance else '回帰係数'
    frames, distributions = [], []
    for group, values in final.items():
        values = values.sort_values(key=abs, ascending=False, kind='stable')
        rows = pd.DataFrame({'説明変数': values.index, metric: values.to_numpy()})
        if group:
            rows.insert(0, '対象', group)
        if importance:
            rows['順位'] = values.rank(method='min', ascending=False).astype(int).to_numpy()
        elif getattr(model, 'link', None) == 'logit' or (
                hasattr(model, 'classes_') and not getattr(model, 'link', None)):
            # Multinomial odds use coefficient differences relative to the first class.
            multi = hasattr(model, 'coef_') and len(final) > 1
            log_odds = values - next(iter(final.values())) if multi else values
            with np.errstate(over='ignore'):
                rows[f'オッズ比（対 {model.classes_[0]}）' if multi else 'オッズ比'] = np.exp(log_odds.to_numpy())
        frames.append(rows)
        distributions.append(pd.DataFrame([fold[group] for fold in samples if group in fold],
                                          columns=values.index).T.reset_index(drop=True))
    full = pd.concat(frames, ignore_index=True)
    draws = pd.concat(distributions, ignore_index=True)
    stability = full.loc[:, :'説明変数'].copy()
    stability['平均値'] = draws.mean(axis=1)
    stability['標準偏差'] = draws.std(axis=1, ddof=1)
    stability['最小値'] = draws.min(axis=1)
    stability['最大値'] = draws.max(axis=1)
    stability['有効回数'] = draws.count(axis=1)
    return metric, full, stability, draws


def effect_plot(metric, full, draws=None):
    import matplotlib.pyplot as plt
    from stats_program.graph_output import GraphOutput
    top = full[metric].abs().sort_values(ascending=False, kind='stable').head(25).index
    view = full.loc[top]
    labels = view['説明変数'].astype(str)
    if '対象' in view:
        labels = view['対象'] + ' ／ ' + labels
    fig, ax = plt.subplots(figsize=(10, max(2.6, .34*len(top)+1.2)), layout='constrained')
    positions = np.arange(len(top))
    if draws is None:
        values = view[metric]
        ax.barh(positions, values, color=np.where(values < 0, '#ce7140', '#16834a'))
    else:
        ax.boxplot([draws.loc[i].dropna().to_numpy() for i in top],
                   positions=positions, vert=False, widths=.55, patch_artist=True,
                   boxprops=dict(facecolor='#a7e6c4'), medianprops=dict(color='#113c32'),
                   showmeans=True, meanprops=dict(marker='D', markerfacecolor='#2563eb',
                                                 markeredgecolor='white'))
    ax.axvline(0, color='#536471', linewidth=.8)
    ax.set_yticks(positions, labels)
    ax.invert_yaxis()
    ax.set_xlabel(metric)
    ax.grid(axis='x', alpha=.2)
    return GraphOutput({metric: fig})
