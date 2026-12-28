"""Run inside the same Pyodide interpreter as the application."""
import json
import unittest
import warnings
from unittest.mock import patch
import numpy as np
import pandas as pd
import web_core as core


def load_analysis_fixture(content, filename):
    # These validation tests deliberately analyze unique integers or labels.
    schema = core.load_csv(content, filename)['variables']
    core.configure([dict(v, isIdentifier=False) for v in schema])


class CoreTests(unittest.TestCase):
    def test_dashboard_rows(self):
        load_analysis_fixture(b'x,y\n1,2\n3,4\n5,6\n7,8\n9,10\n','scope.csv')
        full = core._working
        config = dict(method='descriptive', target='x', predictors=[])
        scope = dict(dataset_id=core._dataset_id,total=5,indices=[0,2,4])
        result = core.analyze(dict(config,dashboard_rows=scope))
        self.assertEqual((result['row_count'],result['n']),(3,3))
        self.assertIs(core._working,full)
        with self.assertRaises(ValueError):
            core.analyze(dict(config,target='unknown',dashboard_rows=scope))
        self.assertIs(core._working,full)
        for rows in ([],[0,0],[1,0],[-1],[5]):
            with self.assertRaises(ValueError):
                core.analyze(dict(config,dashboard_rows=dict(scope,indices=rows)))
        self.assertEqual(core.analyze(config)['row_count'],5)

    def check_replay(self, actual, expected):
        self.assertEqual(actual.keys(), expected.keys())
        for key in actual:
            if key == 'probabilities':
                self.assertEqual([p['class'] for p in actual[key]], [p['class'] for p in expected[key]])
                np.testing.assert_allclose([p['probability'] for p in actual[key]], [p['probability'] for p in expected[key]], atol=1e-10)
            elif isinstance(expected[key], float):
                self.assertAlmostEqual(actual[key], expected[key], places=9)
            else:
                self.assertEqual(actual[key], expected[key])

    def setUp(self):
        rng = np.random.default_rng(42)
        n = 60
        x = rng.normal(size=n)
        z = rng.normal(size=n)
        group = np.where(np.arange(n) % 2, "B", "A")
        self.frame = pd.DataFrame({"年齢":x,"時間":z,"収入":5+2*x-3*z+4*(group=="B"),"所属":group,"地域":["東","西","南"]*20,"コード":["001","002"]*30})
        self.frame.loc[0,"収入"] = np.nan
        self.frame.loc[1,"時間"] = np.nan
        core.load_csv(self.frame.to_csv(index=False).encode(),"test.csv")
        schema = core.summary()["variables"]
        for v in schema:
            if v["name"] == "コード":v["type"]="category"
        core.configure(schema)

    def test_ordinal_phase5(self):
        from stats_program.scale_matrix_analyzer import ScaleMatrixAnalyzer
        from stats_program.statistical_dataset import StatisticalDataset
        from stats_program.reliability_analyzer import alpha, omega
        balanced = pd.DataFrame({'a':[0,0,0,1,1,1], 'b':[0,0,1,0,1,1]})
        # Under a latent bivariate normal, P(0,0)=1/4+asin(rho)/(2*pi).
        matrix = ScaleMatrixAnalyzer(StatisticalDataset(balanced,x=['a','b'])).analyze(
            method='polychoric',ordinal=['a','b']).results
        self.assertAlmostEqual(matrix['matrix'].iloc[0,1],.5,places=4)
        self.assertEqual(matrix['types'].iloc[0,1],'テトラコリック')
        equicorr = .5*np.eye(4)+.5
        self.assertAlmostEqual(alpha(equicorr),.8)
        self.assertAlmostEqual(omega(equicorr),.8)
        rng=np.random.default_rng(42)
        x=rng.normal(size=160)
        cols=list("abcd")
        data=pd.DataFrame({name:np.digitize(x+rng.normal(size=len(x)),[-1,0,1])+1 for name in cols})
        data['z']=x
        data['group']=np.where(x>0,'A','B')
        data.loc[0,'a']=np.nan
        schema=core.load_csv(data.to_csv(index=False).encode(),'scales.csv')['variables']
        for v in schema[:4]:v['type']='ordinal'
        core.configure(schema)
        r=self.run_analysis(method='correlation',predictors=['a','b','z'],correlation_type='mixed')
        self.assertEqual(r['n'],159)
        self.assertTrue(.45<r['tables'][0]['rows'][0][3]<.95)
        self.assertEqual(r['tables'][1]['rows'][0][3],'ポリシリアル')
        ranked=self.run_analysis(method='pca',predictors=cols,matrix_method='spearman')
        ref=np.linalg.eigvalsh(data[cols].dropna().corr(method='spearman'))[::-1]
        np.testing.assert_allclose([row[1] for row in ranked['tables'][0]['rows']],ref)
        self.run_analysis(method='efa',predictors=['a','b','z'],matrix_method='mixed',factor_mode='manual',factors=1)
        for method in ['pca','efa','reliability']:
            with self.subTest(method=method):
                r=self.run_analysis(method=method,predictors=cols,matrix_method='polychoric')
                self.assertTrue(r['graphs'])
                if method=='reliability':
                    self.assertTrue(.5<r['tables'][0]['rows'][2][1]<1)
        r=self.run_analysis(method='reliability',predictors=cols[:2],agreement=True,reverse=['a'])
        self.assertLess(r['tables'][-1]['rows'][1][1],0)
        for m in ['medoids','hierarchical']:
            with self.subTest(m=m):
                r=self.run_analysis(method='cluster',predictors=['group','z','a'],cluster_method=m,clusters=2)
                self.assertEqual(r['tables'][-1]['row_count'],159)
                self.assertEqual(len(r['graphs']),1 if m=='medoids' else 2)

    def test_cross_validation(self):
        rng=np.random.default_rng(6)
        frame=pd.DataFrame({'x':rng.normal(size=80),'y':[1,2,10,2]*20,'g':['A','B']*40})
        schema=core.load_csv(frame.to_csv(index=False).encode(),'cv.csv')['variables']
        schema[1]['type']='category'
        core.configure(schema)
        cfg=dict(method='classification',target='y',predictors=['x','g'],model='logistic',
                 evaluation='repeated',ordinal_evaluation=True,folds=5,repeats=2,seed=17)
        r=self.run_analysis(**cfg)
        self.assertEqual(len(r['graphs']),5)
        self.assertIn('オッズ比',str(r['tables'][2]['columns']))
        self.assertTrue(all(row[-1]==10 for row in r['tables'][3]['rows']))
        summary,folds=r['tables'][:2]
        self.assertEqual(len(folds['rows']),10)
        for i,row in enumerate(summary['rows']):
            values=np.array([f[4+i] for f in folds['rows'] if f[4+i] is not None])
            self.assertAlmostEqual(row[1],values.mean())
            self.assertAlmostEqual(row[2],values.std(ddof=1))
        self.assertTrue(all(f[2:4]==[64,16] for f in folds['rows']))
        self.assertEqual(folds['rows'], self.run_analysis(**cfg)['tables'][1]['rows'])
        self.assertNotEqual([f[4:] for f in folds['rows'][:5]],[f[4:] for f in folds['rows'][5:]])
        schema[1]['type']='ordinal'
        core.configure(schema)
        for model in ('tree','ordered_logit'):
            result=self.run_analysis(**dict(cfg,model=model,ordinal_evaluation=False,
                                            evaluation='kfold',predictors=['x']))
            self.assertEqual(result['cv_count'],5)
            self.assertEqual(len(result['graphs']),5)
            self.assertIn('変数重要度' if model=='tree' else '回帰係数',result['tables'][2]['title'])
            self.assertIn('MAE（段階）',result['prediction_model']['metrics'])
        r=self.run_analysis(method='regression',target='x',predictors=['y','g'],model='linear',
                            evaluation='kfold',ml_modes={'y':'rank'})
        self.assertEqual(r['cv_count'],5)
        self.assertEqual(len(r['graphs']),3)
        self.assertEqual(set(r['prediction_model']['metrics']),{'R²','RMSE','MAE'})
        self.assertEqual(r['prediction_model']['training']['counts'][1][1],80)
        load_analysis_fixture(b'y,x\nA,1\nB,2\nA,3\nB,4\n','small.csv')
        with self.assertRaisesRegex(ValueError,'最小カテゴリ'):
            self.run_analysis(**dict(cfg,predictors=['x'],ordinal_evaluation=False))

        load_analysis_fixture(b'y,x\n'+b'A,1\nB,2\n'*10+b'C,3\n','rare.csv')
        rare=dict(cfg,predictors=['x'],ordinal_evaluation=False)
        with self.assertRaisesRegex(ValueError,'通常のKFold'):
            self.run_analysis(**rare)
        for mode, count in [('kfold',5),('repeated',10)]:
            result=self.run_analysis(**dict(rare,evaluation=mode,cv_split='plain'))
            self.assertEqual(result['cv_count'],count)
            self.assertIn('通常のKFold', ''.join(result['preprocessing']))

    def test_cv_effects(self):
        x=np.arange(40,dtype=float)
        data=pd.DataFrame({'x':x,'y':3*x+2,'g':['A','B']*19+['A','C']})
        load_analysis_fixture(data.to_csv(index=False).encode(),'effects.csv')
        cfg=dict(method='regression',target='y',predictors=['x','g'],evaluation='kfold',
                 folds=5,scale=False)
        result=self.run_analysis(**cfg,model='linear')
        full,stable=result['tables'][2:]
        self.assertAlmostEqual(full['rows'][0][1],3)
        self.assertTrue(np.allclose(stable['rows'][0][1:],[3,0,3,3,5]))
        self.assertEqual(dict((row[0],row[-1]) for row in stable['rows'])['g_C'],4)
        result=self.run_analysis(**cfg,model='tree')
        full,stable=result['tables'][2:]
        self.assertAlmostEqual(sum(row[1] for row in full['rows']),1)
        self.assertEqual(full['rows'][0][2],1)
        self.assertEqual(len(result['graphs']),3)

    def test_nominal_ordinal_evaluation(self):
        from sklearn.metrics import cohen_kappa_score
        frame = pd.DataFrame({'y':[1,2,10]*30,'x':np.random.default_rng(32).normal(size=90)})
        schema = core.load_csv(frame.to_csv(index=False).encode(),'ratings.csv')['variables']
        schema[0]['type']='category'
        core.configure(schema)
        config=dict(method='classification',target='y',predictors=['x'],pca_boundary=False,seed=22)
        for model in ('logistic','tree','forest','boosting','svm'):
            with self.subTest(model=model):
                def tables(enabled):
                    r=self.run_analysis(**config,model=model,ordinal_evaluation=enabled)
                    return {t['title']:t['rows'] for t in r['tables']}
                plain, extra = tables(False), tables(True)
                title='順序を考慮した追加評価'
                self.assertNotIn(title,plain)
                metrics={row[0]:row[-1] for row in extra[title]}
                key='テストデータの予測結果'
                self.assertEqual(plain[key],[row[:-1] for row in extra[key]])
                ranks={'1':0,'2':1,'10':2}
                y,p=np.array([[ranks[str(row[-4])],ranks[str(row[-3])]] for row in extra[key]]).T
                np.testing.assert_array_equal(p-y,[row[-1] for row in extra[key]])
                self.assertAlmostEqual(metrics['MAE（段階）'],np.mean(abs(p-y)))
                self.assertAlmostEqual(metrics['二乗重み付きκ'],cohen_kappa_score(y,p,weights='quadratic'))
        with self.assertRaisesRegex(ValueError,'有限の整数'):
            load_analysis_fixture(b'y,x\nA,1\nB,2\nA,3\nB,4\n','text.csv')
            core.analyze(dict(config,model='tree',ordinal_evaluation=True))

    def test_ordinal_phase4(self):
        from stats_program.ordinal_classifier_analyzer import OrderedClassifier, OrdinalClassifierAnalyzer
        from stats_program.ml_preprocessing import OrderedFeatureEncoder
        encoder=OrderedFeatureEncoder('rank').fit(pd.DataFrame({'x':[1,1,2,5]}))
        np.testing.assert_allclose(encoder.transform(pd.DataFrame({'x':[1,2,5]})).ravel(),[1.5,3,4])
        class Constant:
            def __init__(self,p):
                self.p=p
            def predict_proba(self,X):
                return np.tile([1-self.p,self.p],(len(X),1))
        crossing=OrderedClassifier()
        crossing.models_=[Constant(.2),Constant(.8)]
        np.testing.assert_allclose(crossing.predict_proba([[0]]),[[.5,0,.5]])
        metrics,_=OrdinalClassifierAnalyzer.evaluate([1,2,5],np.eye(3)[[2,1,2]],np.array([1,2,5]))
        self.assertAlmostEqual(metrics['MAE（段階）'],2/3)
        self.assertAlmostEqual(metrics['RPS（正規化）'],1/3)
        self.assertAlmostEqual(metrics['±1段階以内正解率'],2/3)
        rng = np.random.default_rng(22)
        x = rng.normal(size=180)
        y = np.array([1,2,5])[np.digitize(x+rng.normal(size=len(x)),[-.6,.6])]
        frame = pd.DataFrame({'y':y,'x':x,'stage':rng.integers(1,5,len(x)),'group':['A','B']*90})
        schema = core.load_csv(frame.to_csv(index=False).encode(),'ml.csv')['variables']
        schema[0]['type']=schema[2]['type']='ordinal'
        core.configure(schema)
        for method,model,target in [('classification','tree','group'),('regression','linear','x')]:
            r=self.run_analysis(method=method,target=target,predictors=['stage'],model=model,
                                ml_modes={'stage':'cumulative'},pca_boundary=False)
            self.assertEqual(r['prediction_model']['features'][0]['type'],'ordinal')
            core.predict_new({'model_id':r['prediction_model']['id'],'values':{'stage':'2'}})
        for i,key in enumerate(['logistic','tree','forest','boosting','svm','ordered_logit','ordered_probit']):
            with self.subTest(key=key):
                r=self.run_analysis(method='classification',target='y',predictors=['x','stage','group'],
                    model=key,seed=42,max_depth=3,n_estimators=10,
                    ml_modes={'stage':['ordinal','rank','onehot','cumulative','numeric','ordinal','cumulative'][i]})
                self.assertEqual(len(r['graphs']),2)
                rows=r['tables'][-1]['rows']
                self.assertEqual(len(rows),36)
                for row in rows:
                    self.assertAlmostEqual(sum(row[-3:]),1)
                    self.assertGreaterEqual(min(row[-3:]),0)
                    self.assertEqual(row[4],[1,2,5].index(row[2])-[1,2,5].index(row[1]))
                pred=core.predict_new({'model_id':r['prediction_model']['id'],'values':{'x':0,'stage':'2','group':'A'}})
                import json
                restored=json.loads(core.restore_portable_model(core.model_bytes(pred['model_id'])))
                replay=core.predict_new(dict(model_id=restored['id'],values={'x':0,'stage':'2','group':'A'}))
                self.check_replay(dict(replay,model_id=pred['model_id']),pred)
                batch=core.predict_csv(b'group,stage,x\nA,2.0,0\n', restored['id'])
                self.assertEqual(batch['preview'][0][1],pred['prediction'])
                np.testing.assert_allclose(batch['preview'][0][2:5],[p['probability'] for p in pred['probabilities']],atol=1e-10)
                ordered_batch=core.predict_csv(b'group,stage,x,y\nA,2,0,1.0\nA,2,0,5\nA,2,0,\n',restored['id'])
                self.assertEqual(ordered_batch['evaluation']['ranked'],2)
                self.assertAlmostEqual(ordered_batch['evaluation']['metrics']['MAE（段階）'],1)
                self.assertEqual(ordered_batch['preview'][2][3],'')
                core.dispatch('close_model',{})
                self.assertEqual([v['class'] for v in pred['probabilities']],['1','2','5'])
                self.assertAlmostEqual(sum(v['probability'] for v in pred['probabilities']),1)

    def test_multinomial_logit(self):
        rows = [(x, y) for x, counts in [(0,[6,3,1]),(1,[1,3,6])]
                for y, count in zip('ABC', counts) for _ in range(count*5)]
        schema = core.load_csv(pd.DataFrame(rows,columns=['x','y']).to_csv(index=False).encode(), 'multi.csv')['variables']
        schema[0]['type'] = 'numeric'
        schema[1]['type'] = 'category'
        core.configure(schema)
        r = self.run_analysis(method='multinomial_logit', target='y', predictors=['x'], reference='B')
        self.assertEqual(len(r['graphs']), 2)
        mid = r['prediction_model']['id']
        model = core._prediction_models[mid]['model']
        np.testing.assert_allclose(model.coefficients[1], [-np.log(6), np.log(6)])
        pred = core.predict_new(dict(model_id=mid, values={'x':'1'}))
        self.assertEqual(pred['prediction'], 'C')
        np.testing.assert_allclose([v['probability'] for v in pred['probabilities']], [.3,.1,.6])

    def test_ordinal_phase3(self):
        rows = []
        for x, counts in [(1,[6,3,1]),(2,[3,4,3]),(10,[1,3,6])]:
            for y,count in enumerate(counts, 1):
                rows.extend((x,y,i%2) for i in range(count*4))
        csv = pd.DataFrame(rows,columns=['x','y','b']).to_csv(index=False).encode()
        schema = core.load_csv(csv, "ordinal.csv")["variables"]
        schema[0]['type'] = schema[1]['type'] = 'ordinal'
        core.configure(schema)
        args = dict(target='y', predictors=['x'], ordinal_modes={'x':'cumulative'})
        r = self.run_analysis(method='ordinal_logit', **args)
        self.assertEqual(len(r['tables'][2]['rows']),2)
        self.assertEqual(len(r['graphs']),2)
        model_id = r['prediction_model']['id']
        fitted = core._prediction_models[model_id]['model']
        matrix,_ = fitted.design.transform(pd.DataFrame({'x':[1,2,10]}))
        np.testing.assert_array_equal(matrix, [[0,0],[1,0],[1,1]])
        for x in (1,2,10):
            pred = core.predict_new(dict(model_id=model_id,values={'x':str(x)}))
            probs = [v['probability'] for v in pred['probabilities']]
            self.assertAlmostEqual(sum(probs),1)
            self.assertEqual(pred['prediction'],str([1,2,10].index(x)+1))
        with self.assertRaises(ValueError):
            core.predict_new(dict(model_id=model_id,values={'x':'4'}))
        ols = self.run_analysis(method='ols', **args)
        self.assertAlmostEqual(core.predict_new(dict(model_id=ols['prediction_model']['id'],values={'x':'10'}))['prediction'],2.5)
        self.run_analysis(method='binary_logit', **dict(args,target='b'))
        dummy = self.run_analysis(method='ordinal_logit', **dict(args,ordinal_modes={'x':'dummy'}))
        self.assertAlmostEqual(dummy['tables'][0]['rows'][3][1],r['tables'][0]['rows'][3][1],places=5)

    def test_ordinal_phase2(self):
        data = b"a,b,c,g\n1,2,3,A\n1,2,4,B\n2,3,5,A\n2,3,6,B\n3,4,7,A\n3,4,8,B\n,5,9,A\n"
        schema = core.load_csv(data, "ordinal.csv")["variables"]
        schema[2]["isIdentifier"] = False
        for v in schema[:3]:
            v['type'] = 'ordinal'
        core.configure(schema)
        def run(method, predictors=['b'], **kw):
            return self.run_analysis(method=method, target='a', predictors=predictors, **kw)
        cross = run('cross')
        for row in cross['tables'][-1]['rows'][:5]:
            self.assertAlmostEqual(row[1], 1.)
        self.assertEqual(len(run('cross',['g'])['tables']), 10)
        sign = run('paired', paired_test='sign')
        self.assertEqual(sign['tables'][1]['rows'][1][1], .03125)
        self.assertEqual(len(sign['graphs']), 1)
        f = run('paired', ['b','c'], paired_test='friedman')
        self.assertAlmostEqual(f['tables'][0]['rows'][-1][1], 1.)
        self.assertEqual(len(f['tables'][-1]['rows']), 3)
        trend = run('group', group_test='jt', direction='greater')
        self.assertEqual(trend['tables'][-1]['rows'][0][1], 12.)
        with self.assertRaises(ValueError):
            run('group', ['g'], group_test='jt')

    def test_ordinal_variables(self):
        csv = b"rank,binary,decimal,text,empty,infinite\n-1,0,1,A,,1\n,1,1.5,B,,inf\n3.0,0,2,B,,2\n"
        schema = core.load_csv(csv, "ordinal.csv")["variables"]
        self.assertEqual([v["can_ordinal"] for v in schema], [True, True, False, False, False, False])
        schema[0]["type"] = "ordinal"
        result = core.configure(schema)
        self.assertEqual(result["variables"][0]["type"], "ordinal")
        self.assertEqual(result["group_counts"]["text"]["rank"], 2)
        frame, _ = core._frame(dict(method="descriptive", target="rank", predictors=[]))
        self.assertEqual(frame["rank"].dropna().tolist(), [-1, 3])
        one = self.run_analysis(method="descriptive", target="rank")
        self.assertEqual(one["tables"][0]["rows"][0][1:3], [2, 1])
        schema[1]["type"] = "ordinal"
        core.configure(schema)
        options = dict(method="descriptive", target="rank", predictors=["binary"],
                       levels="3,2,1,0,-1", value_labels="A,B,C,D,E", moments=True, box_width=1)
        result = self.run_analysis(**options)
        self.assertEqual(len(result["graphs"]), 3)
        summary, freq, boxes = result["tables"]
        self.assertEqual(summary["rows"][0][5], "3 A")
        self.assertEqual(summary["rows"][1][1], 3)
        self.assertEqual(freq["rows"][1][2], 0)
        self.assertEqual(freq["rows"][4][-1], 100)
        self.assertEqual(boxes["rows"][0][1:], [50, 0, 50, 50])
        with self.assertRaises(ValueError):
            core.analyze(dict(options, levels="1,2,3"))
        for i in range(2, len(schema)):
            invalid = [dict(v) for v in schema]
            invalid[i].update(type="ordinal", can_ordinal=True)
            with self.assertRaisesRegex(ValueError, "順序尺度"):
                core.configure(invalid)

    def test_category_counts(self):
        data = b"flag,group,region,pair\n1,A,A,2\n0,A,B,3\n,A,C,2\n1,B,C,3\n"
        schema = core.load_csv(data, "groups.csv")["variables"]
        self.assertEqual([v["category_count"] for v in schema], [2, 2, 3, 2])
        schema[-1]["type"] = "category"
        self.assertEqual(core.configure(schema)["variables"][-1]["category_count"], 2)

    def test_binary_initial_type(self):
        data = b"flag,decimal,constant,pair,count\n1,0.0,1,2,0\n0,1.0,1,1,1\n,NA,1,2,2\n"
        schema = core.load_csv(data, "binary.csv")["variables"]
        self.assertEqual([v["type"] for v in schema],
                         ["category", "category", "numeric", "numeric", "numeric"])
        schema[0]["type"] = "numeric"
        self.assertEqual(core.configure(schema)["variables"][0]["type"], "numeric")

    def run_analysis(self, **config):
        result=core.analyze(config)
        json.dumps(result,allow_nan=False)
        self.assertTrue(result["tables"])
        for graph in result["graphs"]:
            self.assertTrue(graph["png"].startswith("iVBOR"))
        return result

    def test_independent_t_tests(self):
        from scipy.stats import t
        core.load_csv(b"y,g\n1,0\n2,0\n3,0\n2,1\n4,1\n6,1\n8,1\n,1\n", "t.csv")
        result = self.run_analysis(method="group", group_test="t_test", target="y", predictors=["g"])
        self.assertEqual(len(result["graphs"]), 3)
        rows = result["tables"][1]["rows"]
        self.assertEqual([row[0] for row in rows], ["Student", "Welch"])
        for row, se, df in zip(rows, [np.sqrt(22/5*7/12), np.sqrt(2)], [5, 216/53]):
            stat = -3/se
            margin = t.ppf(.975, df)*se
            np.testing.assert_allclose(row[1:], [-3, stat, df, 2*t.sf(abs(stat), df),
                -3-margin, -3+margin, -3/np.sqrt(22/5), stat/np.sqrt(stat**2+df)])

    def test_t_test_invalid_groups(self):
        core.load_csv(b"y,g\n1,A\n2,A\n3,B\n4,B\n,C", "t.csv")
        with self.assertRaisesRegex(ValueError, "2値"):
            core.analyze(dict(method="group", group_test="t_test", target="y", predictors=["g"]))
        for rows, message in [(b"1,A\n2,B\n3,C", "2群"), (b"1,A\n2,A\n3,B", "2件"),
                              (b"2,A\n2,A\n3,B\n3,B", "分散")]:
            load_analysis_fixture(b"y,g\n"+rows, "t.csv")
            with self.assertRaisesRegex(ValueError, message):
                core.analyze(dict(method="group", group_test="t_test", target="y", predictors=["g"]))

    def test_binary_logit(self):
        self.frame['コード'] = ['X','X','Y','Y']*15
        core.load_csv(self.frame.to_csv(index=False).encode(), 'binary.csv')
        cfg = dict(method='binary_logit', target='所属', predictors=['年齢','コード'], event='A')
        r = self.run_analysis(**cfg)
        self.assertEqual(len(r['graphs']), 4, r['warnings'])
        self.assertEqual(r['tables'][2]['rows'][1][0], 'A')
        self.assertEqual(sum(row[0] for row in r['tables'][4]['rows']), 60)
        self.assertEqual(len(r['tables'][1]['rows']), 3)
        from statsmodels.formula.api import logit
        ref = logit('y ~ x + C(g)', pd.DataFrame({'y':(self.frame['所属']=='A').astype(int),
                    'x':self.frame['年齢'], 'g':self.frame['コード']})).fit(disp=False)
        self.assertAlmostEqual(r['tables'][1]['rows'][1][1], ref.params['x'])
        self.assertAlmostEqual(r['tables'][1]['rows'][1][6], np.exp(ref.params['x']))
        self.assertAlmostEqual(dict(r['tables'][3]['rows'])['Brierスコア'],
                               np.mean((ref.predict()-ref.model.endog)**2))
        categorical = self.run_analysis(**{**cfg, 'predictors':['コード'], 'focal':'コード'})
        self.assertEqual(len(categorical['graphs']), 4, categorical['warnings'])
        for target in ('年齢', '所属'):
            with self.assertRaises(ValueError):
                core.analyze({**cfg, 'target':target, 'predictors':['所属']})
        load_analysis_fixture(b"y,x\nA,1\nB,2\nC,3\n", "three.csv")
        with self.assertRaisesRegex(ValueError, '2値'):
            core.analyze(dict(method='binary_logit', target='y', predictors=['x']))

    def test_csv_and_types(self):
        self.assertEqual(core._working["コード"].iloc[0],"001")
        before=core._working.copy()
        schema=core.summary()["variables"]
        next(v for v in schema if v["name"]=="所属")["type"]="numeric"
        with self.assertRaisesRegex(ValueError,"数値に変換"):
            core.configure(schema)
        pd.testing.assert_frame_equal(core._working,before)
        for content in (b"x,x\n1,2", b"x\n", b"", b"x,y\n1,2,3\n", b'x,y\n1,"unterminated'):
            with self.assertRaises(ValueError):core.load_csv(content,"invalid.csv")
        pd.testing.assert_frame_equal(core._working,before)
        result=core.load_csv("年齢,所属\n21,東京\n30,大阪\n".encode("cp932"),"日本語.csv")
        self.assertEqual(result["rows"],2)

    def test_descriptive_category(self):
        r = self.run_analysis(method='descriptive', target='所属', predictors=[])
        self.assertEqual(dict(r['tables'][0]['rows'])['最頻値'], 'A、B')
        self.assertEqual(r['tables'][1]['rows'], [['A', 30, 50], ['B', 30, 50]])

    def test_descriptive_missing_and_exports(self):
        r=self.run_analysis(method="descriptive",target="収入",predictors=[],bins=10)
        self.assertEqual((r["n"],r["excluded"]),(59,1))
        stats=dict(r["tables"][0]["rows"])
        self.assertAlmostEqual(stats["mean"],self.frame["収入"].mean())
        self.assertEqual(stats["Missing value"],1)
        t=core._table("test",pd.DataFrame({"x":["=1+1","normal"]}))
        self.assertIn("'=1+1",core.export_table(t["id"])["csv"])

    def test_welch_matches_scipy(self):
        from scipy.stats import ttest_ind
        r=self.run_analysis(method="group",target="収入",predictors=["所属"])
        stats=dict(r["tables"][1]["rows"])
        a=self.frame.loc[self.frame["所属"]=="A","収入"].dropna()
        b=self.frame.loc[self.frame["所属"]=="B","収入"].dropna()
        expected=ttest_ind(a,b,equal_var=False)
        self.assertAlmostEqual(stats["F-statistic"],expected.statistic**2)
        self.assertAlmostEqual(stats["p-value"],expected.pvalue)
        self.assertNotIn("eta2",stats)

    def test_eta_squared_uses_ordinary_anova(self):
        from scipy.stats import f_oneway
        from stats_program.group_descriptive_analyzer import GroupDescriptiveAnalyzer
        from stats_program.statistical_dataset import StatisticalDataset
        groups=[np.array([1.,2.,3.]),np.array([2.,5.,8.,11.,14.]),np.array([0.,1.,2.,3.,4.,5.,6.])]
        frame=pd.DataFrame({"値":np.concatenate(groups),"群":np.repeat(["A","B","C"],[len(g) for g in groups])})
        core.load_csv(frame.to_csv(index=False).encode(),"unbalanced.csv")
        r=self.run_analysis(method="group",target="値",predictors=["群"])
        welch=dict(r["tables"][1]["rows"])
        ordinary=dict(r["tables"][2]["rows"])
        f_expected,p_expected=f_oneway(*groups)
        df1,df2=2,len(frame)-3
        expected=f_expected*df1/(f_expected*df1+df2)
        overall=frame["値"].mean()
        ss_between=sum(len(g)*(g.mean()-overall)**2 for g in groups)
        ss_total=sum((frame["値"]-overall)**2)
        self.assertAlmostEqual(ordinary["eta2"],expected)
        self.assertAlmostEqual(ordinary["eta2"],ss_between/ss_total)
        self.assertAlmostEqual(ordinary["F-statistic"],f_expected)
        self.assertAlmostEqual(ordinary["p-value"],p_expected)
        self.assertEqual((ordinary["df1"],ordinary["df2"]),(df1,df2))
        old=welch["F-statistic"]*welch["df1"]/(welch["F-statistic"]*welch["df1"]+welch["df2"])
        self.assertNotAlmostEqual(ordinary["eta2"],old,places=4)
        direct=GroupDescriptiveAnalyzer(StatisticalDataset(frame,y="値",x=["群"])).analyze().results
        self.assertAlmostEqual(direct["anova_results"]["eta2"],expected)
        self.assertAlmostEqual(direct["anova_results"]["F-statistic"],welch["F-statistic"])

    def test_eta_squared_boundary_values(self):
        from stats_program.group_descriptive_analyzer import student_anova_effect_size
        equal_means=student_anova_effect_size([np.array([1.,2.,3.]),np.array([0.,2.,4.])])
        self.assertEqual(equal_means["eta2"],0)
        for values,expected in [([1.,1.,1.,4.,4.,4.],1),([2.,2.,2.,2.,2.,2.],None)]:
            frame=pd.DataFrame({"値":values,"群":["A"]*3+["B"]*3})
            core.load_csv(frame.to_csv(index=False).encode(),"constant.csv")
            r=self.run_analysis(method="group",target="値",predictors=["群"])
            effect=dict(next(t for t in r["tables"] if t["title"].startswith("効果量"))["rows"])
            self.assertEqual(effect["eta2"],expected)
            self.assertFalse(any(t["title"]=="Welchの分散分析" for t in r["tables"]))

    def test_cross(self):
        r=self.run_analysis(method="cross",target="所属",predictors=["地域"])
        self.assertEqual((r["n"],r["excluded"]),(60,0))
        self.assertEqual(len(r["tables"]),10)
        views={t['cross_key']:t for t in r['tables']}
        def matrix(key):
            return np.array([row[1:] for row in views[key]['rows']])
        n=matrix('cross_table')
        np.testing.assert_allclose(matrix('expected'),np.outer(n.sum(1),n.sum(0))/n.sum())
        np.testing.assert_allclose(matrix('row_ratio').sum(1),100)
        np.testing.assert_allclose(matrix('column_ratio').sum(0),100)
        self.assertEqual(sum(sum(row[1:]) for row in r["tables"][0]["rows"]),60)
        self.assertEqual(list(views)[:2], ['cross_table','expected'])
        self.assertEqual(list(views)[-2:], ['none','holm'])
        self.assertIn('期待度数',core.export_table(views['expected']['id'])['title'])
        raw, corrected = matrix('none').ravel(), matrix('holm').ravel()
        order = raw.argsort()
        expected = np.maximum.accumulate(raw[order] * np.arange(raw.size, 0, -1))
        np.testing.assert_allclose(corrected[order], np.minimum(expected, 1))

    def test_games_howell_two_groups_matches_welch_t(self):
        from scipy.stats import ttest_ind
        from stats_program.group_descriptive_analyzer import games_howell_comparisons
        a=np.array([1.,2.,4.,5.])
        b=np.array([3.,5.,7.,9.,11.,13.])
        row=games_howell_comparisons([("A",a),("B",b)]).iloc[0]
        reference=ttest_ind(a,b,equal_var=False)
        self.assertAlmostEqual(row["調整済みp値"],reference.pvalue,places=10)
        self.assertAlmostEqual(row["自由度"],reference.df)
        self.assertAlmostEqual(row["q値"],np.sqrt(2)*abs(reference.statistic))
        self.assertAlmostEqual(row["平均差(A−B)"],a.mean()-b.mean())
        interval=reference.confidence_interval()
        self.assertAlmostEqual(row["95%CI下限"],interval.low,places=8)
        self.assertAlmostEqual(row["95%CI上限"],interval.high,places=8)

    def test_games_howell_keeps_pairwise_df_even_with_equal_variances(self):
        from scipy.stats import tukey_hsd,studentized_range
        from stats_program.group_descriptive_analyzer import games_howell_comparisons
        a=np.array([1.,2.,3.,4.,5.]);groups=[a,a+.2,a+8]
        table=games_howell_comparisons(list(zip(["A","B","C"],groups)))
        reference=tukey_hsd(*groups).pvalue
        for index,(i,j) in enumerate([(0,1),(0,2),(1,2)]):
            q=abs(groups[i].mean()-groups[j].mean())/np.sqrt(a.var(ddof=1)/len(a))
            pair_df=2*(len(a)-1)
            self.assertAlmostEqual(table.iloc[index]["自由度"],pair_df)
            self.assertAlmostEqual(table.iloc[index]["q値"],q)
            self.assertAlmostEqual(table.iloc[index]["調整済みp値"],studentized_range.sf(q,3,pair_df),places=10)
        # Games–Howell uses pairwise df=8; Tukey pools df=12 across all groups.
        self.assertNotAlmostEqual(table.iloc[0]["調整済みp値"],reference[0,1],places=6)
        self.assertEqual(list(table["判定"]),["有意差なし","有意差あり","有意差あり"])

    def test_games_howell_web_output_and_highlights(self):
        from scipy.stats import ttest_ind,studentized_range
        groups=[np.array([1.,2.,3.,4.,5.]),np.array([1.,2.,3.,4.,6.]),np.array([12.,15.,18.,21.,24.,27.,30.])]
        frame=pd.DataFrame({"値":np.concatenate(groups),"群":np.repeat(["A","B","C"],[len(g) for g in groups])})
        frame.loc[len(frame)]=[np.nan,"A"]
        core.load_csv(frame.to_csv(index=False).encode(),"games-howell.csv")
        r=self.run_analysis(method="group",target="値",predictors=["群"])
        t=next(t for t in r["tables"] if t["title"].startswith("Games"))
        self.assertEqual(r["excluded"],1)
        self.assertEqual(t["highlight_rows"],[False,True,True])
        self.assertEqual(len(t["rows"]),3)
        p_index=t["columns"].index("調整済みp値")
        lower_index=t["columns"].index("95%CI下限")
        upper_index=t["columns"].index("95%CI上限")
        se_index=t["columns"].index("標準誤差")
        for index,(i,j) in enumerate([(0,1),(0,2),(1,2)]):
            reference=ttest_ind(groups[i],groups[j],equal_var=False)
            expected=studentized_range.sf(np.sqrt(2)*abs(reference.statistic),3,reference.df)
            row=t["rows"][index]
            self.assertAlmostEqual(row[p_index],expected,places=10)
            diff=groups[i].mean()-groups[j].mean()
            lower,upper=row[lower_index],row[upper_index]
            self.assertAlmostEqual((lower+upper)/2,diff)
            q_critical=np.sqrt(2)*(upper-diff)/row[se_index]
            self.assertAlmostEqual(studentized_range.sf(q_critical,3,reference.df),.05,places=8)
            self.assertEqual(not lower<=0<=upper,t["highlight_rows"][index])
            self.assertEqual(t["highlight_rows"][index],t["rows"][index][t["columns"].index("判定")]=="有意差あり")
        exported=core.export_table(t["id"])["csv"]
        self.assertIn("95%CI下限,95%CI上限",exported)
        self.assertIn("調整済みp値",exported)
        self.assertIn("有意差あり",exported)

    def test_games_howell_unavailable_pairs(self):
        from stats_program.group_descriptive_analyzer import games_howell_comparisons
        result=games_howell_comparisons([("A",[1.,2.,3.]),("B",[4.]),("C",[2.,4.,6.])])
        self.assertEqual(list(result["判定"]),["算出不可","有意差なし","算出不可"])
        self.assertTrue(result.loc[[0,2],["95%CI下限","95%CI上限"]].isna().all().all())
        constant=games_howell_comparisons([("A",[1.,1.]),("B",[4.,4.])]).iloc[0]
        self.assertEqual(constant["判定"],"算出不可")
        self.assertTrue(np.isnan(constant["調整済みp値"]))
        with self.assertRaises(ValueError):games_howell_comparisons([],alpha=1)

    def test_ols_dummy_degrees_and_coefficients(self):
        r=self.run_analysis(method="ols",target="収入",predictors=["年齢","時間","所属"])
        rows={x[0]:x for x in r["tables"][1]["rows"]}
        self.assertAlmostEqual(rows["年齢"][1],2)
        self.assertAlmostEqual(rows["時間"][1],-3)
        self.assertAlmostEqual(rows["所属_B"][1],4)
        self.assertEqual(r["n"],58)
        anova=r["tables"][2]["rows"]
        self.assertEqual(anova[0][1],3)
        self.assertEqual(anova[1][1],54)
        prediction=core.predict_new({"model_id":r["prediction_model"]["id"],"values":{"年齢":2,"時間":3,"所属":"B"}})
        self.assertAlmostEqual(prediction["prediction"],4)
        self.assertLessEqual(prediction["prediction_interval"]["lower"],prediction["prediction"])
        self.assertGreaterEqual(prediction["prediction_interval"]["upper"],prediction["prediction"])

    def test_knn(self):
        cfg = dict(method='regression', target='収入', predictors=['年齢','時間'], model='knn')
        for evaluation in ('holdout', 'kfold'):
            result = self.run_analysis(**cfg, evaluation=evaluation, n_neighbors=3)
            if evaluation == 'holdout':
                self.assertEqual(len(result['graphs']), 2)
            mid = result['prediction_model']['id']
            pipeline = core._prediction_models[mid]['model']
            self.assertEqual(pipeline.named_steps['model'].n_neighbors, 3)
            values = {'年齢':'1.5','時間':'0'}
            pred = core.predict_new(dict(model_id=mid, values=values))
            model = pipeline.named_steps['model']
            point = pipeline[0].transform(pd.DataFrame([{'年齢':1.5, '時間':0.0}]))
            nearest = np.argsort(np.linalg.norm(model._fit_X - point, axis=1))[:3]
            self.assertAlmostEqual(pred['prediction'], model._y[nearest].mean())
            restored = json.loads(core.restore_portable_model(core.model_bytes(mid)))
            replay = core.predict_new(dict(model_id=restored['id'], values=values))
            self.assertAlmostEqual(replay['prediction'], pred['prediction'])
        for k in (0, -1, 1.5, True, 999):
            with self.assertRaisesRegex(ValueError, '近傍数'):
                self.run_analysis(**cfg, n_neighbors=k)

    def test_ridge_cv(self):
        cfg = dict(method='regression', target='収入', predictors=['年齢','時間'], model='ridge', evaluation='kfold')
        result = self.run_analysis(**cfg, alpha=2.5)
        self.assertEqual(result['cv_count'], 5)
        pipeline = core._prediction_models[result['prediction_model']['id']]['model']
        self.assertEqual(pipeline.named_steps['model'].alpha, 2.5)
        for alpha in (0, -1, True, 'NaN', 'inf'):
            with self.assertRaisesRegex(ValueError, '正則化'):
                self.run_analysis(**cfg, alpha=alpha)

    def test_ml_regression_all_models(self):
        for model in ("linear","ridge","tree","forest","boosting"):
            with self.subTest(model=model):
                r=self.run_analysis(method="regression",target="収入",predictors=["年齢","時間","所属"],model=model,n_estimators=10,max_depth=4,test_fraction=.2,seed=42)
                self.assertEqual(r["n"],58)
                self.assertEqual(r["train_count"]+r["test_count"],58)
                if model=="linear":self.assertAlmostEqual(r["tables"][1]["rows"][1][1],1)
                model_id=r["prediction_model"]["id"]
                values={"年齢":"1.5","時間":"0","所属":"B"}
                forecast=core.predict_new({"model_id":model_id,"values":values})
                import json
                restored=json.loads(core.restore_portable_model(core.model_bytes(model_id)))
                replay=core.predict_new(dict(model_id=restored['id'],values=forecast['values']))
                self.check_replay(dict(replay,model_id=model_id),forecast)
                batch=core.predict_csv('ID,所属,時間,年齢\r\n0001,B,0,1.5\r\n0002,B,0,NA\r\n'.encode('cp932'),restored['id'])
                self.assertIsNone(batch['evaluation'])
                y=forecast['prediction']
                scoring=core.predict_csv(('所属,収入,時間,年齢,残差\n'+''.join(f'B,{v},0,1.5,a\n' for v in [y+3,y-1,'NA','abc'])+'B,30,0,,b\n').encode('cp932'),restored['id'])
                self.assertEqual(scoring['evaluation']['count'],2)
                self.assertEqual(scoring['columns'][1:4],['実測_収入','予測_収入','残差_2'])
                self.assertAlmostEqual(scoring['preview'][0][3],3)
                self.assertAlmostEqual(scoring['preview'][1][3],-1)
                self.assertEqual(scoring['preview'][2][3],'')
                self.assertEqual(scoring['preview'][3][2],y)
                self.assertEqual(scoring['preview'][4][2:4],['',''])
                self.assertIn('所属,収入,時間,年齢,残差,予測_収入,残差_2,予測メモ',scoring['csv'])
                self.assertAlmostEqual(scoring['evaluation']['metrics']['R²'],-.25)
                self.assertAlmostEqual(scoring['evaluation']['metrics']['RMSE'],np.sqrt(5))
                self.assertAlmostEqual(scoring['evaluation']['metrics']['MAE'],2)
                self.assertIsNone(core._batch_evaluation(restored,[],[(3,5),(3,4)])['metrics']['R²'])
                self.assertTrue(any(t.get('predictionColumn') is not None for t in r['tables']))
                self.assertEqual(restored['training']['counts'][1][1], r['train_count'])
                if model=='linear':
                    original=next(t for t in restored['details'] if '標準化前' in t['title'])
                    coefficients=dict(original['rows'])
                    self.assertAlmostEqual(coefficients['切片']+1.5*coefficients['年齢']+coefficients['所属 = B'], forecast['prediction'])
                saved=core.model_bytes(model_id)
                self.assertIn('収入',saved.decode('utf-8'))
                old=json.loads(saved)
                self.assertEqual(old['format'],'DataWorks')
                old['metadata'].pop('details')
                old['metadata'].pop('training')
                info=json.loads(core.restore_portable_model(json.dumps(old).encode()))
                self.assertIn('重み' if model in ('linear','ridge') else '分岐回数',info['details'][0]['title'])
                self.assertEqual(batch['failed'],1)
                self.assertAlmostEqual(batch['preview'][0][1],forecast['prediction'])
                self.assertIn('0001,B,0,1.5,',batch['csv'])
                self.assertIn('0002,B,0,NA,,予測不可',batch['csv'])
                core.dispatch('close_model',{})
                pipeline=core._prediction_models[model_id]["model"]
                if model in ("linear","ridge"):
                    rows=next(t["rows"] for t in r["tables"] if t["title"]=="モデル係数（前処理後の尺度）")
                    self.assertEqual(rows[0][0],"切片")
                    self.assertAlmostEqual(rows[0][1],pipeline.named_steps["model"].intercept_)
                    np.testing.assert_allclose([row[1] for row in rows[1:]],pipeline.named_steps["model"].coef_,atol=1e-6)
                if model=="boosting":
                    self.assertEqual(pipeline.named_steps["model"].max_depth,4)
                    self.assertEqual(pipeline.named_steps["model"].learning_rate,.1)
                    self.assertTrue(any(t["title"]=="変数重要度" for t in r["tables"]))
                expected=pipeline.predict(pd.DataFrame([{"年齢":1.5,"時間":0.,"所属":"B"}]))[0]
                self.assertAlmostEqual(forecast["prediction"],expected)
                if model=="linear":self.assertAlmostEqual(forecast["prediction"],12)
                self.assertEqual(forecast["metrics"],r["prediction_model"]["metrics"])
                self.assertIn("テストRMSE",forecast["metrics"])

    def test_classification_all_models(self):
        for model in ("logistic","tree","forest","svm","boosting"):
            with self.subTest(model=model):
                r=self.run_analysis(method="classification",target="所属",predictors=["年齢","時間","地域"],model=model,n_estimators=10,test_fraction=.2,seed=42)
                self.assertEqual(r["n"],59)
                self.assertEqual(r["test_count"],12)
                self.assertTrue(any("PCA" in g["title"] for g in r["graphs"]))
                model_id=r["prediction_model"]["id"]
                forecast=core.predict_new({"model_id":model_id,"values":{"年齢":1,"時間":0,"地域":"東"}})
                import json
                restored=json.loads(core.restore_portable_model(core.model_bytes(model_id)))
                replay=core.predict_new(dict(model_id=restored['id'],values=forecast['values']))
                self.check_replay(dict(replay,model_id=model_id),forecast)
                core.dispatch('close_model',{})
                pipeline=core._prediction_models[model_id]["model"]
                if model=="boosting":
                    self.assertEqual(pipeline.named_steps["model"].max_depth,3)
                    self.assertTrue(any(g["title"]=="Feature importance" for g in r["graphs"]))
                frame=pd.DataFrame([{"年齢":1.,"時間":0.,"地域":"東"}])
                self.assertEqual(forecast["prediction"],pipeline.predict(frame)[0])
                probabilities=forecast["probabilities"]
                self.assertAlmostEqual(sum(p["probability"] for p in probabilities),1)
                self.assertAlmostEqual(forecast["predicted_probability"],next(p["probability"] for p in probabilities if p["class"]==forecast["prediction"]))
                self.assertEqual(forecast["metrics"],r["prediction_model"]["metrics"])

    def test_variable_label_metadata(self):
        table = self.run_analysis(method="descriptive", target="収入", predictors=[], bins=10)
        self.assertTrue(any('収入' in t['text'] for g in table['graphs'] for t in g['text_positions']))
        result = self.run_analysis(method="regression",target="収入",predictors=["年齢","時間"],model="linear")
        mid = result["prediction_model"]["id"]
        values = {"年齢":1, "時間":2}
        expected = core.predict_new(dict(model_id=mid,values=values))
        labels = [["収入","給与"],["年齢","同名"],["時間","同名"]]
        for encrypted in (False,True):
            raw = core.model_bytes(mid,for_encryption=encrypted,variable_labels=json.dumps(labels+[["所属","不要"]]))
            restore = core.restore_authenticated_model if encrypted else core.restore_portable_model
            meta = json.loads(restore(raw))
            self.assertEqual(meta['variable_labels'],labels)
            actual = core.predict_new(dict(model_id=meta["id"],values=values))
            self.check_replay(dict(actual,model_id=mid),expected)
        self.assertNotIn("variable_labels",json.loads(core.model_bytes(mid))["metadata"])
        self.assertEqual(json.loads(core.dispatch("export_dataset","{}")).splitlines()[0],','.join(self.frame.columns))

    def test_new_prediction_validation_and_lifecycle(self):
        r=self.run_analysis(method="regression",target="収入",predictors=["年齢","所属"],model="linear")
        model_id=r["prediction_model"]["id"]
        def predict(values):return core.predict_new({"model_id":model_id,"values":values})
        for values in ({"年齢":"","所属":"A"},{"年齢":"NaN","所属":"A"},{"年齢":"inf","所属":"A"},{"年齢":True,"所属":"A"},{"年齢":1},{"年齢":1,"所属":"未登録"},{"年齢":1,"所属":"A","別の列":2}):
            with self.subTest(values=values),self.assertRaises(ValueError):predict(values)
        forecast=predict({"年齢":1000,"所属":"A"})
        self.assertTrue(any("範囲" in w for w in forecast["warnings"]))
        # A later fit must not replace an older history entry's model.
        self.run_analysis(method="regression",target="収入",predictors=["年齢"],model="tree")
        self.assertEqual(forecast,predict({"年齢":1000,"所属":"A"}))
        schema=core.summary()["variables"]
        core.configure(schema)
        self.assertEqual(forecast,predict({"年齢":1000,"所属":"A"}))
        bad=[dict(v) for v in schema]
        next(v for v in bad if v["name"]=="所属")["type"]="numeric"
        with self.assertRaises(ValueError):core.configure(bad)
        self.assertEqual(forecast,predict({"年齢":1000,"所属":"A"}))
        next(v for v in schema if v["name"]=="時間")["use"]=False
        core.configure(schema)
        with self.assertRaisesRegex(ValueError,"再実行"):predict({"年齢":1,"所属":"A"})
        new=self.run_analysis(method="regression",target="収入",predictors=["年齢"],model="linear")
        with self.assertRaises(ValueError):core.load_csv(b"x,x\n1,2","bad.csv")
        self.assertIn(new["prediction_model"]["id"],core._prediction_models)
        core.load_csv(b"x,y\n1,2\n3,4","new.csv")
        self.assertFalse(core._prediction_models)

    def test_clustering(self):
        r=self.run_analysis(method="cluster",predictors=["年齢","時間"],clusters=3,seed=42)
        self.assertEqual((r["n"],r["excluded"]),(59,1))
        self.assertEqual(len(r["graphs"]),3)
        self.assertEqual(sum(row[1] for row in r["tables"][2]["rows"]),59)

    def test_analysis_filters_threadpoolctl_proxy_deprecation(self):
        def analyze_with_warnings(data, schema, config):
            warnings.warn_explicit('JsProxy.as_object_map() is deprecated. Use as_py_json() instead.',
                                   RuntimeWarning, 'threadpoolctl.py', 1, module='threadpoolctl')
            warnings.warn_explicit('Analysis warning', RuntimeWarning, 'threadpoolctl.py', 2,
                                   module='threadpoolctl')
            return {'warnings': core._active_warnings.get()}

        with patch.dict(core.ANALYZERS, cluster=analyze_with_warnings):
            result = core.analyze(dict(method='cluster', predictors=['年齢', '時間']))
        self.assertEqual(result['warnings'], ['Analysis warning'])

    def test_validation(self):
        for kwargs in [dict(method="ols",target="所属",predictors=["年齢"]),dict(method="regression",target="収入",predictors=["収入"]),dict(method="cross",target="所属",predictors=["年齢"]),dict(method="cluster",predictors=["年齢"],clusters=100),dict(method="classification",target="所属",predictors=["年齢"],test_fraction=.9)]:
            with self.subTest(kwargs=kwargs),self.assertRaises(ValueError):core.analyze(kwargs)
        schema=core.summary()["variables"]
        next(v for v in schema if v["name"]=="年齢")["use"]=False
        core.configure(schema)
        with self.assertRaisesRegex(ValueError,"除外した変数"):
            core.analyze(dict(method="descriptive",target="年齢",predictors=[]))

    def test_csv_resource_limits_are_early_and_atomic(self):
        before=core._working.copy(deep=True)
        cases=[('MAX_FILE_BYTES',4,b'x\n1\n2\n'),('MAX_ROWS',2,b'x\n1\n2\n3\n'),
               ('MAX_COLUMNS',1,b'x,y\n1,2\n'),('MAX_CELLS',3,b'x,y\n1,2\n3,4\n')]
        for name,limit,content in cases:
            with self.subTest(name=name),patch.object(core,name,limit),patch.object(core.pd,'read_csv',side_effect=AssertionError('must guard before pandas')):
                with self.assertRaises(ValueError):core.load_csv(content,'too-large.csv')
            pd.testing.assert_frame_equal(core._working,before)
        content=b'x,y\n1,2\n3,4\n'
        with patch.object(core,'MAX_FILE_BYTES',len(content)),patch.object(core,'MAX_ROWS',2),patch.object(core,'MAX_COLUMNS',2),patch.object(core,'MAX_CELLS',4):
            self.assertEqual(core.load_csv(content,'boundary.csv')['rows'],2)

    def test_category_and_expansion_guards_precede_allocation(self):
        frame=pd.DataFrame({'y':np.arange(60),'id':['ID'+str(i) for i in range(60)],'group':['A','B']*30})
        load_analysis_fixture(frame.to_csv(index=False).encode(),'ids.csv')
        # High-cardinality columns may be uploaded and excluded; only selected columns are guarded.
        with patch.object(core,'_render_graph',return_value=None):
            self.assertEqual(core.analyze({'method':'descriptive','target':'y','predictors':[]})['n'],60)
        for config in [dict(method='cross',target='id',predictors=['group']),dict(method='group',target='y',predictors=['id']),dict(method='ols',target='y',predictors=['id'])]:
            with self.subTest(config=config),patch.object(core.pd,'get_dummies',side_effect=AssertionError('must guard before encoding')):
                with self.assertRaisesRegex(ValueError,'カテゴリ'):core.analyze(config)
        frame['id']=['G'+str(i%30) for i in range(60)]
        load_analysis_fixture(frame.to_csv(index=False).encode(),'expanded.csv')
        with patch.object(core.pd,'get_dummies',side_effect=AssertionError('must guard before encoding')):
            with self.assertRaisesRegex(ValueError,'20列'):core.analyze(dict(method='ols',target='y',predictors=['id']))
        with patch.object(core,'MAX_MATRIX_CELLS',10),patch.object(core.pd,'get_dummies',side_effect=AssertionError('must guard before encoding')):
            with self.assertRaisesRegex(ValueError,'100万セル'):core.analyze(dict(method='regression',target='y',predictors=['id']))

    def test_model_and_export_retention_are_bounded(self):
        outputs=[]
        with patch.object(core,'_render_graph',return_value=None):
            for i in range(core.MAX_MODELS+1):
                outputs.append(core.analyze(dict(method='regression',target='収入',predictors=['年齢'],model='linear',seed=i)))
        self.assertEqual(len(core._prediction_models),core.MAX_MODELS)
        self.assertEqual(len(core._result_exports),core.MAX_RESULTS)
        with self.assertRaisesRegex(ValueError,'利用できません'):
            core.predict_new({'model_id':outputs[0]['prediction_model']['id'],'values':{'年齢':1}})
        with self.assertRaisesRegex(ValueError,'保存期間'):
            core.export_table(outputs[0]['tables'][0]['id'])
        self.assertTrue(np.isfinite(core.predict_new({'model_id':outputs[-1]['prediction_model']['id'],'values':{'年齢':1}})['prediction']))

    def test_tables_have_bounded_previews_and_lazy_full_csv(self):
        table=core._table('large',pd.DataFrame({'value':range(501)}))
        self.assertEqual(len(table['rows']),core.PREVIEW_ROWS)
        self.assertEqual(table['row_count'],501)
        self.assertNotIn('csv',table)
        exported=core.export_table(table['id'])['csv']
        self.assertEqual(len(exported.splitlines()),502)
        self.assertIn('500',exported)
        with patch.object(core,'MAX_RESULT_CELLS',1),patch.object(core,'_render_graph',return_value=None):
            with self.assertRaisesRegex(ValueError,'結果表の合計'):core.analyze(dict(method='descriptive',target='年齢',predictors=[]))
        self.assertIsNone(core._active_exports.get())

    def test_silhouette_sample_and_distance_chunks_are_bounded(self):
        import sklearn
        from stats_program import cluster_analyzer
        scaled=np.column_stack([np.arange(5000),np.arange(5000)%7]).astype(float)
        labels=np.arange(5000)%3
        seen=[]
        def fake_samples(values,groups):
            seen.append((len(values),sklearn.get_config()['working_memory']))
            self.assertLessEqual(len(values),30)
            return np.full(len(values),.5)
        with patch.object(cluster_analyzer,'MAX_SILHOUETTE_ROWS',30),patch('sklearn.metrics.silhouette_samples',side_effect=fake_samples):
            scores,indices=cluster_analyzer._sampled_silhouette(scaled,labels,42)
            repeated,again=cluster_analyzer._sampled_silhouette(scaled,labels,42)
        self.assertEqual(seen,[(30,16),(30,16)])
        np.testing.assert_array_equal(indices,again)
        self.assertEqual(np.isfinite(scores).sum(),30)
        self.assertTrue(np.isnan(scores[np.setdiff1d(np.arange(5000),indices)]).all())
        with patch.object(cluster_analyzer,'MAX_SILHOUETTE_ROWS',12),patch.object(core,'_render_graph',return_value=None),patch('sklearn.metrics.silhouette_score',side_effect=AssertionError('duplicate quadratic pass')):
            result=core.analyze(dict(method='cluster',predictors=['年齢','時間'],clusters=3,seed=42))
        self.assertTrue(result['silhouette']['sampled'])
        self.assertEqual(result['silhouette']['sample_size'],12)
        labeled=next(t for t in result['tables'] if t['title']=='クラスタ割当データ')
        score_column=labeled['columns'].index('シルエットスコア')
        self.assertEqual(sum(row[score_column] is not None for row in labeled['rows']),12)
        self.assertTrue(any('近似' in message for message in result['warnings']))

    def test_graph_failure_does_not_discard_numbers_or_models(self):
        import matplotlib.pyplot as plt
        with patch('matplotlib.figure.Figure.savefig',side_effect=ValueError('injected render failure')):
            result=core.analyze(dict(method='descriptive',target='収入',predictors=[]))
        self.assertFalse(result['graphs'])
        self.assertEqual(dict(result['tables'][0]['rows'])['N'],59)
        self.assertTrue(any('injected render failure' in message for message in result['warnings']))
        self.assertFalse(plt.get_fignums())
        with patch('sklearn.decomposition.PCA.fit_transform',side_effect=ValueError('PCA plot failed')):
            result=core.analyze(dict(method='regression',target='収入',predictors=['年齢','時間'],model='linear'))
        self.assertIn('prediction_model',result)
        self.assertTrue(any('PCA plot failed' in message for message in result['warnings']))
        self.assertTrue(all(graph is not None for graph in result['graphs']))
        with patch.object(pd.DataFrame,'corr',side_effect=ValueError('correlation plot failed')):
            result=core.analyze(dict(method='ols',target='収入',predictors=['年齢','時間']))
        self.assertIn('prediction_model',result)
        self.assertTrue(any('correlation plot failed' in message for message in result['warnings']))
        self.assertTrue(result['graphs'])

    def test_boxplot_keyword_compatibility(self):
        from stats_program.plot_helpers import boxplot

        class ModernAxis:
            def boxplot(self,values,tick_labels=None,showmeans=False):self.labels=tick_labels
        class LegacyAxis:
            def boxplot(self,values,labels=None,showmeans=False):self.labels=labels
        for axis in [ModernAxis(),LegacyAxis()]:
            boxplot(axis,[[1,2],[3,4]],['A','B'])
            self.assertEqual(axis.labels,['A','B'])

    def test_graph_labels_are_real_variable_and_category_names(self):
        original_render=core._render_graph
        captured=[]
        def inspect_plot(title,create_output):
            def checked_output():
                output=create_output()
                figure,=output.graph_dict.values()
                ax=figure.axes[0]
                labels=[ax.get_xlabel(),ax.get_ylabel()]
                labels += [label.get_text() for label in ax.get_xticklabels()+ax.get_yticklabels()]
                labels += [text.get_text() for text in ax.texts]
                legend=ax.get_legend()
                if legend is not None:labels += [text.get_text() for text in legend.get_texts()]
                captured.extend(labels)
                return output
            return original_render(title,checked_output)
        with patch.object(core,'_render_graph',side_effect=inspect_plot):
            grouped=core.analyze(dict(method='group',target='収入',predictors=['地域']))
            ols=core.analyze(dict(method='ols',target='収入',predictors=['年齢','時間','所属']))
            classified=core.analyze(dict(method='classification',target='地域',predictors=['年齢','時間'],model='tree',max_depth=3,pca_boundary=False))
        for name in ['収入','地域','東','西','南','年齢','時間','所属_B','地域（実測）','地域（予測）']:
            self.assertIn(name,captured)
        for placeholder in ['C1','C2','C3','V1','V2','X1','X2']:
            self.assertNotIn(placeholder,captured)
        for result in [grouped,ols,classified]:
            self.assertFalse(any('Glyph' in message for message in result['warnings']))

    def test_japanese_font_coverage_and_missing_asset(self):
        from matplotlib.ft2font import FT2Font
        name=core.configure_plot_font()
        self.assertIn('Noto Sans JP',name)
        glyphs=FT2Font(core.PLOT_FONT_PATH).get_charmap()
        for character in '年齢収入地域東西南所属未参加':
            self.assertIn(ord(character),glyphs)
        with patch.object(core,'_plot_font_name',None),patch.object(core,'PLOT_FONT_PATH','/missing-font.otf'):
            result=core.analyze(dict(method='descriptive',target='年齢',predictors=[]))
        self.assertTrue(result['tables'])
        self.assertFalse(result['graphs'])
        self.assertTrue(any('日本語フォントがありません' in message for message in result['warnings']))

    def test_version_mismatch_is_explicit(self):
        core.verify_versions(tuple(core.EXPECTED_VERSIONS))
        with patch('importlib.metadata.version',return_value='unexpected'):
            with self.assertRaisesRegex(RuntimeError,'バージョン'):core.verify_versions(['matplotlib'])

    def test_graph_budget_and_model_size_guards(self):
        with patch.object(core,'MAX_GRAPHS',1):
            result=core.analyze(dict(method='group',target='収入',predictors=['所属']))
        self.assertEqual(len(result['graphs']),1)
        self.assertTrue(any('グラフは最大' in text for text in result['warnings']))
        self.assertIsNone(core._active_plot_budget.get())
        with patch.object(core,'MAX_GRAPH_BYTES',1):
            result=core.analyze(dict(method='descriptive',target='収入',predictors=[]))
        self.assertFalse(result['graphs'])
        self.assertTrue(result['tables'])
        with patch.object(core, 'MAX_GRAPHS', 1), patch('stats_program.ols_analyzer.OLSAnalyzer.predictor_pca_scores') as pca:
            result = core.analyze(dict(method='ols', target='収入', predictors=['年齢', '時間']))
        self.assertEqual([graph['title'] for graph in result['graphs']], ['Correlation'])
        self.assertTrue(any('グラフは最大' in text for text in result['warnings']))
        self.assertIn('prediction_model', result)
        pca.assert_not_called()
        with patch.object(core, 'MAX_GRAPHS', 1), patch(
            'stats_program.base_classifier_analyzer.BaseClassifierAnalyzer.pca_boundary'
        ) as boundary:
            result = core.analyze(dict(method='classification', model='logistic', target='地域',
                                       predictors=['年齢', '時間']))
        self.assertEqual([graph['title'] for graph in result['graphs']], ['Confusion matrix (test)'])
        self.assertIn('prediction_model', result)
        boundary.assert_not_called()
        frame=pd.DataFrame({'x':np.arange(2001),'group':['A' if i%2 else 'B' for i in range(2001)]})
        load_analysis_fixture(frame.to_csv(index=False).encode(),'svm-limit.csv')
        with self.assertRaisesRegex(ValueError,'2,000行'):
            core.analyze(dict(method='classification',target='group',predictors=['x'],model='svm'))
        frame=pd.DataFrame({'x':np.arange(5000),'y':np.arange(5000)%17})
        load_analysis_fixture(frame.to_csv(index=False).encode(),'forest-limit.csv')
        with self.assertRaisesRegex(ValueError,'推定メモリ'):
            core.analyze(dict(method='regression',target='y',predictors=['x'],model='forest',n_estimators=500,max_depth=20))
        with self.assertRaisesRegex(ValueError,'勾配ブースティング決定木の推定メモリ'):
            core.analyze(dict(method='regression',target='y',predictors=['x'],model='boosting',n_estimators=500,max_depth=20))
        for rate in (0, 1.01, True, 'NaN', 'invalid'):
            with self.subTest(rate=rate), self.assertRaisesRegex(ValueError,'学習率'):
                core.analyze(dict(method='regression',target='y',predictors=['x'],model='boosting',learning_rate=rate))


suite=unittest.defaultTestLoader.loadTestsFromTestCase(CoreTests)
outcome=unittest.TextTestRunner(verbosity=2).run(suite)
if not outcome.wasSuccessful():raise RuntimeError("Core tests failed")
