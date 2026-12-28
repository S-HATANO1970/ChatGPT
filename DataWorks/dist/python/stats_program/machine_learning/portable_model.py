"""Portable prediction data. No Python objects or executable instructions on disk."""
import json
import numpy as np
from scipy.special import expit, ndtr, softmax

FORMAT = 'DataWorks'
LIMIT = 128 * 1024 * 1024


def preprocessing(transformer):
    columns = []
    for _, step, names in transformer.transformers_:
        steps = getattr(step, 'steps', [('', step)])
        for pos, name in enumerate(names):
            col = dict(name=name, degree=1)
            for _, op in steps:
                if hasattr(op, 'categories_'):
                    col['categories'] = op.categories_[pos].tolist()
                elif hasattr(op, 'levels_'):
                    col.update(mode=op.mode, levels=op.levels_.tolist(), ranks=op.ranks_.tolist())
                elif hasattr(op, 'degree'):
                    col['degree'] = int(op.degree)
                elif hasattr(op, 'scale_'):
                    end = pos + col['degree']
                    col.update(mean=op.mean_[pos:end].tolist(), scale=op.scale_[pos:end].tolist())
            columns.append(col)
    return columns


def transform(columns, row):
    result = []
    for col in columns:
        value = row[col['name']]
        if 'categories' in col:
            values = [float(value == x) for x in col['categories']]
        elif 'levels' in col:
            levels = col['levels']
            if col['mode'] == 'cumulative':
                values = [float(value >= x) for x in levels[1:]]
            else:
                scores = col['ranks'] if col['mode'] == 'rank' else np.arange(len(levels))
                values = [np.interp(value, levels, scores)]
        else:
            degree = col['degree']
            if degree not in range(1, 6):
                raise ValueError()
            values = np.cumprod([float(value)] * degree)
        if 'mean' in col:
            if len(col['mean']) != len(values) or len(col['scale']) != len(values):
                raise ValueError()
            values = (np.asarray(values) - col['mean']) / col['scale']
        result.extend(values)
    x = np.asarray(result, dtype=float)
    if x.ndim != 1 or not 1 <= len(x) <= 100 or not np.isfinite(x).all():
        raise ValueError('説明変数の変換結果が不正です。')
    return x


def tree_data(est):
    t = est.tree_
    return dict(left=t.children_left.tolist(), right=t.children_right.tolist(),
                feature=t.feature.tolist(), threshold=t.threshold.tolist(),
                value=t.value[:, 0, :].tolist())


def leaf(tree, x):
    i = 0
    while tree['left'][i] != -1:
        j = tree['left'][i] if float(x[tree['feature'][i]]) <= tree['threshold'][i] else tree['right'][i]
        if j <= i:
            raise ValueError('決定木の構造が不正です。')
        i = j
    return np.asarray(tree['value'][i], dtype=float)


def parameters(est, key):
    if key == 'knn':
        return dict(n_neighbors=est.n_neighbors, X=est._fit_X.tolist(), y=est._y.tolist())
    if key in ('linear', 'ridge', 'logistic'):
        return dict(weights=est.coef_.tolist(), bias=np.asarray(est.intercept_).tolist())
    if key in ('tree', 'forest'):
        return dict(trees=[tree_data(t) for t in ([est] if key == 'tree' else est.estimators_)])
    if key == 'boosting':
        initial = est._raw_predict_init(np.zeros((1, est.n_features_in_), dtype=np.float32))[0]
        return dict(initial=initial.tolist(), rate=est.learning_rate,
                    stages=[[tree_data(t) for t in stage] for stage in est.estimators_])
    if key == 'svm':
        return dict(vectors=est.support_vectors_.tolist(), gamma=float(est._gamma),
                    counts=est.n_support_.tolist(), dual=est._dual_coef_.tolist(),
                    bias=est._intercept_.tolist(), a=est.probA_.tolist(), b=est.probB_.tolist())
    raise ValueError('未対応のモデルです。')


def _parameters_from_pipeline(record, metadata):
    prep, est = record['model'].steps
    est = est[1]
    key = metadata['model']
    data = dict(metadata=metadata, columns=preprocessing(prep[1]))
    if metadata['method'] == 'classification':
        data['classes'] = est.classes_.tolist()
    if metadata.get('ordered'):
        if est.link:
            data.update(keep=est.keep_.tolist(), weights=est.fit_.params[:len(est.keep_)].tolist(),
                        cuts=est.fit_.model.transform_threshold_params(est.fit_.params)[1:-1].tolist())
        else:
            data['models'] = [parameters(m, key) for m in est.models_]
    else:
        data['params'] = parameters(est, key)
    return data


def encode(record, metadata):
    data = record.get('portable') or _parameters_from_pipeline(record, metadata)
    # Keep the model description first. Session identifiers are assigned on import.
    fields = ('method', 'model', 'target', 'ordered', 'features', 'metrics', 'evaluation', 'details', 'training', 'variable_labels')
    document = {'format': FORMAT, 'metadata': {k:metadata[k] for k in fields if k in metadata}}
    for key in ('columns', 'classes', 'params', 'models', 'keep', 'weights', 'cuts'):
        if key in data:
            document[key] = data[key]
    raw = (json.dumps(document, ensure_ascii=False, allow_nan=False, indent=2) + '\n').encode('utf-8')
    if len(raw) > LIMIT:
        raise ValueError('モデルファイルは128 MiB以下にしてください。')
    return raw


def coupled_probabilities(r):
    # LIBSVM pairwise probability coupling (Wu, Lin and Weng).
    k = len(r)
    q = -r * r.T
    np.fill_diagonal(q, (r*r).sum(axis=0))
    p = np.full(k, 1./k)
    for _ in range(max(100, k)):
        qp = q @ p
        total = p @ qp
        if max(abs(qp-total)) < .005/k:
            break
        for t in range(k):
            delta = (total-qp[t])/q[t,t]
            p[t] += delta
            total = (total+delta*(delta*q[t,t]+2*qp[t]))/(1+delta)**2
            qp = (qp+delta*q[t])/(1+delta)
            p /= 1+delta
    return p


def svm(d, x, k):
    sv = np.asarray(d['vectors'], dtype=float)
    if sv.ndim != 2 or sv.shape[1] != len(x):
        raise ValueError()
    kernels = np.exp(-d['gamma'] * ((sv-x)**2).sum(axis=1))
    dual = np.asarray(d['dual'], dtype=float)
    offsets = np.cumsum([0]+d['counts'])
    votes = np.zeros(k)
    r = np.zeros((k,k))
    n = 0
    for i in range(k):
        for j in range(i+1,k):
            a, b = slice(offsets[i], offsets[i+1]), slice(offsets[j], offsets[j+1])
            margin = dual[j-1,a] @ kernels[a] + dual[i,b] @ kernels[b] + d['bias'][n]
            votes[i if margin > 0 else j] += 1
            r[i,j] = np.clip(expit(-margin*d['a'][n]-d['b'][n]), 1e-7, 1-1e-7)
            r[j,i] = 1-r[i,j]
            n += 1
    return votes.argmax(), coupled_probabilities(r)


def evaluate(key, d, x, k):
    if key == 'svm':
        return svm(d, x, k)
    if key in ('linear', 'ridge', 'logistic'):
        raw = np.asarray(d['weights'], dtype=float) @ x + d['bias']
    elif key in ('tree', 'forest'):
        xf = x.astype(np.float32)
        raw = np.mean([leaf(t, xf) for t in d['trees']], axis=0)
        if k:
            return raw.argmax(), raw/raw.sum()
    elif key == 'boosting':
        xf = x.astype(np.float32)
        raw = np.asarray(d['initial'], dtype=float)
        for stage in d['stages']:
            raw += d['rate'] * np.array([leaf(t, xf)[0] for t in stage])
    else:
        raise ValueError()
    if not k:
        return float(np.asarray(raw).item()), None
    if k == 2:
        p = expit(raw[0])
        return int(raw[0] > 0), np.array([1-p, p])
    return raw.argmax(), softmax(raw)


def infer(data, row):
    meta = data['metadata']
    key = meta['model']
    x = transform(data['columns'], row)
    k = len(data.get('classes', []))
    if key == 'knn':
        return float(data['_knn'].predict([x])[0]), None
    if not meta.get('ordered'):
        index, probs = evaluate(key, data['params'], x, k)
        if not k:
            if not np.isfinite(index):
                raise ValueError()
            return index, None
    elif key in ('ordered_logit', 'ordered_probit'):
        score = x[data['keep']] @ np.asarray(data['weights'], dtype=float)
        cdf = expit if key == 'ordered_logit' else ndtr
        probs = np.diff(cdf(np.asarray(data['cuts'])-score), prepend=0., append=1.)
        index = probs.argmax()
    else:
        from scipy.optimize import isotonic_regression
        above = [evaluate(key, m, x, 2)[1][1] for m in data['models']]
        probs = -np.diff(isotonic_regression(above, increasing=False).x, prepend=1., append=0.)
        index = probs.argmax()
    if probs.shape != (k,) or not np.isfinite(probs).all() or min(probs)<0 or not np.isclose(probs.sum(),1):
        raise ValueError('予測確率が不正です。')
    return data['classes'][index], probs


def decode(content):
    try:
        if len(content)>LIMIT:
            raise ValueError()
        data = json.loads(content.decode('utf-8-sig'))
        if data['format'] != FORMAT:
            raise ValueError()
        meta = data['metadata']
        keys = {'classification': ('tree','forest','boosting','logistic','svm','ordered_logit','ordered_probit'),
                'regression': ('tree','forest','boosting','linear','ridge','knn')}
        if meta['model'] not in keys[meta['method']] or not isinstance(meta['target'], str):
            raise ValueError()
        if (not isinstance(meta['metrics'], dict) or not isinstance(meta['evaluation'], str)
                or not isinstance(meta['features'], list) or not isinstance(data['columns'], list)
                or not all(v is None or isinstance(v, (float, int)) for v in meta['metrics'].values())):
            raise ValueError()
        if meta['method']=='classification':
            if (not isinstance(data['classes'], list) or not 2 <= len(data['classes']) <= 100
                    or not all(isinstance(v, (str, int, float)) for v in data['classes'])):
                raise ValueError()
        elif 'classes' in data or meta.get('ordered'):
            raise ValueError()
        sample = {}
        for f in meta['features']:
            name = f['name']
            if not isinstance(name, str) or name in sample:
                raise ValueError()
            if f['type']=='numeric':
                sample[name] = float(f['minimum'])
                float(f['maximum'])
            elif (f['type'] in ('ordinal','category') and isinstance(f['categories'], list)
                  and all(isinstance(v, str) for v in f['categories'])):
                first = f['categories'][0]
                sample[name] = float(first) if f['type']=='ordinal' else first
            else:
                raise ValueError()
        if not sample or sorted(sample)!=sorted(c['name'] for c in data['columns']):
            raise ValueError()
        if meta['model'] == 'knn':
            from sklearn.neighbors import KNeighborsRegressor
            params = data['params']
            data['_knn'] = KNeighborsRegressor(
                n_neighbors=params['n_neighbors'], algorithm='kd_tree'
            ).fit(np.asarray(params['X'], dtype=float), np.asarray(params['y'], dtype=float))
        infer(data, sample)
        return dict(portable=data, metadata=meta)
    except Exception as exc:
        raise ValueError('モデルの形式が不正か、ファイルが破損しています。') from exc
