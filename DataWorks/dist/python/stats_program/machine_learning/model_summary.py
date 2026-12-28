"""Compact, display-only summaries for supervised models. Never store sample rows."""
import numpy as np


def training_summary(record, result, config):
    meta = record['metadata']
    counts = ([['全件再学習', result['n']], ['検証回数', result['cv_count']]] if 'cv_count' in result
              else [['学習件数', result['train_count']], ['テスト件数', result['test_count']]])
    meta['training'] = {
        'counts': [['読込件数', result['row_count']], *counts, ['除外件数', result['excluded']],
                   ['乱数シード', config.get('seed', 42)]],
        'preprocessing': result['preprocessing'],
        'tables': [{k: t[k] for k in ('title', 'columns', 'rows')} for t in result['tables']
                   if t['title'] in ('交差検証の評価', '回帰モデルの評価', '順序分類の評価', '正解率',
                                     '混同行列（行：実測、列：予測）', '分類評価（適合率・再現率・F1）')]
    }
    meta['details'] = describe(record)


def expanded_columns(columns):
    rows = []
    for col in columns:
        name = col['name']
        if 'categories' in col:
            rows.extend([f'{name} = {v}', 'ダミー変数', None, None] for v in col['categories'])
            continue
        if col.get('mode') == 'cumulative':
            rows.extend([f'{name} ≥ {v}', '累積ダミー', None, None] for v in col['levels'][1:])
            continue
        for i in range(col['degree']):
            label = name if not i else f'{name}^{i+1}'
            kind = {'rank':'平均順位', 'ordinal':'段階番号'}.get(col.get('mode'), '多項式' if i else '数値')
            rows.append([label, kind, col['mean'][i] if 'mean' in col else None,
                         col['scale'][i] if 'scale' in col else None])
    return rows


def describe(record):
    from stats_program.portable_model import preprocessing
    meta = record['metadata']
    key = meta['model']
    data = record.get('portable')
    if data is None:
        pipeline = record['model']
        est = pipeline.named_steps['model']
        columns = preprocessing(pipeline.named_steps['preprocessor'])
        labels = list(getattr(est, 'classes_', []))
    else:
        columns = data['columns']
        labels = data.get('classes', [])
    expanded = expanded_columns(columns)
    names = [r[0] for r in expanded]
    tables = []

    def add(title, heads, rows, note=''):
        tables.append(dict(title=title, columns=heads, rows=rows, note=note))

    ordered = meta.get('ordered')
    if key in ('ordered_logit', 'ordered_probit'):
        if data is None:
            keep = est.keep_
            weights = est.fit_.params[:len(keep)]
            cuts = est.fit_.model.transform_threshold_params(est.fit_.params)[1:-1]
        else:
            keep, weights, cuts = data['keep'], data['weights'], data['cuts']
        add('順序回帰の係数', ['特徴量','重み'], [[names[i], w] for i,w in zip(keep, weights)],
            '前処理後の尺度で推定した係数です。定数列と従属列は除いています。')
        add('カテゴリの境界', ['段階','閾値'], [[f'{labels[i]} → {labels[i+1]}', c] for i,c in enumerate(cuts)])
    else:
        models = (data['models'] if ordered else [data['params']]) if data is not None else (est.models_ if ordered else [est])
        heads = [f'{v} 超' for v in labels[:-1]] if ordered else []
        if key in ('linear','ridge','logistic'):
            rows = []
            for m in models:
                w,b = (m['weights'], m['bias']) if data is not None else (m.coef_, m.intercept_)
                rows.extend(np.column_stack((np.atleast_1d(b), np.atleast_2d(w))))
            if not ordered:
                heads = ['重み'] if key in ('linear','ridge') else ([f'{labels[1]}（対 {labels[0]}）'] if len(labels)==2 else list(map(str, labels)))
            def coefficient_table(title, values, note):
                add(title, ['特徴量', *heads], [[n,*v] for n,v in zip(['切片',*names],np.asarray(values).T)], note)
            coefficient_table('切片と特徴量の重み', rows, '学習時の前処理を適用した値に掛ける係数です。' +
                              ('順序分類では各列が境界を超えるかを判定するモデルです。' if ordered else ''))
            if any(r[2] is not None for r in expanded):
                unscaled = np.array(rows, dtype=float)
                unscaled[:,1:] /= [r[3] if r[3] is not None else 1 for r in expanded]
                unscaled[:,0] -= unscaled[:,1:] @ [r[2] if r[2] is not None else 0 for r in expanded]
                coefficient_table('標準化前の尺度に換算した係数', unscaled,
                                  '多項式、ダミー変数、順位などの変換は維持し、標準化だけを元に戻しています。')
        elif key in ('tree','forest','boosting'):
            stats, importance = [], []
            for i,m in enumerate(models):
                if data is None:
                    trees = [m] if key=='tree' else list(np.asarray(m.estimators_,dtype=object).ravel())
                    importance.append(m.feature_importances_)
                    depth = max(t.get_depth() for t in trees)
                    leaves = sum(t.get_n_leaves() for t in trees)
                    rate = getattr(m, 'learning_rate', None)
                else:
                    trees = m.get('trees') or [t for stage in m['stages'] for t in stage]
                    counts = np.zeros(len(names), dtype=int)
                    depth = leaves = 0
                    for tree in trees:
                        left, right, features = tree['left'], tree['right'], tree['feature']
                        depths = [0]*len(left)
                        for j,child in enumerate(left):
                            if child == -1:
                                leaves += 1
                                continue
                            counts[features[j]] += 1
                            depths[child] = depths[right[j]] = depths[j]+1
                        depth = max(depth,max(depths))
                    importance.append(counts)
                    rate = m.get('rate')
                stats.append([heads[i] if ordered else '全体',len(trees),depth,leaves,rate])
            rows = [[n,*v] for n,v in zip(names,np.asarray(importance).T)]
            rows.sort(key=lambda r: -sum(r[1:]))
            title = '特徴量重要度' if data is None else '特徴量ごとの分岐回数'
            add(title, ['特徴量', *(heads or [title])],rows,
                '各特徴量が分岐に使われた回数です。重要度の値はファイルに記録されていません。' if data is not None else
                '各特徴量が分岐による不純度の減少にどれだけ寄与したかを示します。')
            add('決定木の構成',['対象','木の本数','最大深さ','葉の総数','学習率'],stats)
        elif key == 'knn':
            neighbors = est.n_neighbors if data is None else data['params']['n_neighbors']
            add('k近傍回帰の設定', ['近傍数 k', '距離', '予測方法'], [[neighbors, 'ユークリッド距離', '単純平均']],
                '保存ファイルには前処理後の説明変数と目的変数の学習データが含まれます。')
        elif key=='svm':
            support, pairs = [], []
            for index,m in enumerate(models):
                if data is None:
                    counts, gamma, bias, a, b = m.n_support_, m._gamma, m.intercept_, m.probA_, m.probB_
                else:
                    counts, gamma, bias, a, b = m['counts'], m['gamma'], m['bias'], m['a'], m['b']
                    if len(counts)==2:
                        bias = [-bias[0]]
                classes = [f'{labels[index]} 以下',heads[index]] if ordered else labels
                support.extend([c,n,gamma] for c,n in zip(classes,counts))
                q = 0
                for i,c in enumerate(classes):
                    for d in classes[i+1:]:
                        pairs.append([c,d,bias[q],a[q],b[q]])
                        q += 1
            add('SVMの構成',['カテゴリ','サポートベクトル数','γ'],support,
                'RBFカーネルを使うため、入力特徴量ごとの固定の重みはありません。')
            add('SVMの切片と確率校正',['カテゴリ1','カテゴリ2','切片','校正係数 A','校正係数 B'],pairs)
    add('前処理後の特徴量',['特徴量','変換','標準化の平均','標準化の除数'],expanded)
    return tables
