"""Run in actual Pyodide; statistical references use independent formulations."""
import unittest
import json
from unittest.mock import patch
import numpy as np
import pandas as pd
from scipy import stats
import web_core as core
import statistical_extensions as ext


class ExtensionTests(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(2026)
        n = 72
        z, w, noise = rng.normal(size=(3, n))
        x = z + noise
        y = 2*z + .7*noise + rng.normal(size=n)
        self.frame = pd.DataFrame({'介入前': x, '介入後': y, '年齢': z, '時間': w,
                                   '3群': np.repeat(['基礎', '応用', '実践'], [18, 24, 30]),
                                   '2群': np.repeat(['東', '西'], [29, 43])})
        self.frame.loc[0, '介入前'] = np.nan
        self.frame.loc[1:2, '介入後'] = np.nan
        self.frame.loc[3:5, '年齢'] = np.nan
        self.load(self.frame)

    def load(self, frame):
        schema = core.load_csv(frame.to_csv(index=False).encode(), '日本語検証.csv')['variables']
        core.configure([dict(v, isIdentifier=False) for v in schema])

    def analyze(self, **config):
        result = core.analyze(config)
        json.dumps(result, allow_nan=False)
        self.assertTrue(result['tables'])
        self.assertFalse(any('Glyph' in note for note in result['warnings']))
        return result

    def matrix(self, result, title):
        table = next(t for t in result['tables'] if t['title'] == title)
        return pd.DataFrame([row[1:] for row in table['rows']], index=[row[0] for row in table['rows']], columns=table['columns'][1:], dtype=float)

    def test_correlation_all_types_pairwise_missing_and_pvalues(self):
        names = ['介入前', '介入後', '年齢']
        for method, label, function in [('pearson', 'Pearson', stats.pearsonr), ('spearman', 'Spearman', stats.spearmanr), ('kendall', 'Kendall τ-b', stats.kendalltau)]:
            with self.subTest(method=method):
                r = self.analyze(method='correlation', predictors=names, controls=[], correlation_type=method)
                c = self.matrix(r, label+'相関係数行列')
                p = self.matrix(r, '相関のp値行列（多重比較補正なし）')
                n = self.matrix(r, '相関の有効標本サイズ行列')
                np.testing.assert_allclose(c, self.frame[names].corr(method=method))
                self.assertTrue(np.isnan(np.diag(p)).all())
                coefficient_table=r['tables'][0]
                expected_mask=np.isfinite(p.to_numpy()) & (p.to_numpy()<.05)
                self.assertEqual(coefficient_table['highlight_cells'],[[False]+row.tolist() for row in expected_mask])
                self.assertIn('多重比較補正なし',coefficient_table['note'])
                for a, b in [('介入前', '介入後'), ('介入前', '年齢'), ('介入後', '年齢')]:
                    pair = self.frame[[a,b]].dropna()
                    self.assertEqual(n.loc[a,b], len(pair))
                    self.assertAlmostEqual(p.loc[a,b], function(pair[a],pair[b]).pvalue, places=12)
                self.assertEqual(n.loc['介入前','介入後'],69)
                self.assertIn('ペアワイズ',r['usage_text'])
                self.assertEqual(len(r['graphs']),1)

    def test_partial_pearson_spearman_match_precision_and_ols_pvalues(self):
        import statsmodels.api as sm
        names, controls = ['介入前', '介入後'], ['年齢', '時間']
        for method in ['pearson','spearman']:
            r = self.analyze(method='correlation',predictors=names,controls=controls,correlation_type=method)
            complete = self.frame[names+controls].dropna()
            if method == 'spearman':complete=complete.rank(method='average')
            precision = np.linalg.inv(complete.cov().to_numpy())
            expected_r = -precision[0,1]/np.sqrt(precision[0,0]*precision[1,1])
            fitted = sm.OLS(complete[names[1]], sm.add_constant(complete[[names[0]]+controls])).fit()
            c = self.matrix(r,'偏相関係数行列')
            p = self.matrix(r,'偏相関のp値行列（多重比較補正なし）')
            coefficient_table=next(t for t in r['tables'] if t['title']=='偏相関係数行列')
            self.assertEqual(coefficient_table['highlight_cells'],[[False]+row.tolist() for row in (p.to_numpy()<.05)])
            self.assertAlmostEqual(c.iloc[0,1],expected_r,places=12)
            self.assertAlmostEqual(p.iloc[0,1],fitted.pvalues[names[0]],places=12)
            conditions=dict(next(t for t in r['tables'] if t['title']=='偏相関の分析条件')['rows'])
            self.assertEqual(conditions['使用標本サイズ'],66)
            self.assertEqual(conditions['自由度'],62)
            self.assertEqual(len(r['graphs']),2)
            if method=='spearman':self.assertIn('近似的', ' '.join(r['preprocessing']))

    def test_correlation_validation(self):
        for config in [dict(predictors=['介入前']),dict(predictors=['介入前','介入後'],controls=['介入前']),dict(predictors=['介入前','2群']),dict(predictors=['介入前','介入後'],controls=['年齢'],correlation_type='kendall'),dict(predictors=['介入前','介入後'],correlation_type='bad')]:
            with self.assertRaises(ValueError):core.analyze({'method':'correlation',**config})
        many = pd.DataFrame({str(i):np.arange(5) for i in range(21)})
        self.load(many)
        with self.assertRaisesRegex(ValueError,'2〜20'):core.analyze(dict(method='correlation',predictors=list(many)))

    def test_matrix_variable_named_like_index_label_and_export(self):
        self.load(pd.DataFrame({'項目':[1.,2.,3.,4.], '介入後':[2.,4.,3.,5.]}))
        r=self.analyze(method='correlation',predictors=['項目','介入後'])
        self.assertEqual(r['tables'][0]['columns'],['項目（行）','項目','介入後'])
        exported=core.export_table(r['tables'][0]['id'])['csv']
        self.assertIn('項目（行）,項目,介入後',exported)

    def test_constant_and_insufficient_correlation(self):
        frame=pd.DataFrame({'定数':[1,1,1,1], '測定':[2,3,np.nan,np.nan], '空欄':[np.nan]*4})
        self.load(frame)
        schema=core.summary()['variables']
        for variable in schema:variable['type']='numeric'
        core.configure(schema)
        r=self.analyze(method='correlation',predictors=list(frame))
        c=self.matrix(r,'Pearson相関係数行列')
        np.testing.assert_equal(np.diag(c),[1,1,1])
        self.assertTrue(np.isnan(c.iloc[0,1]))
        self.assertFalse(any(any(row) for row in r['tables'][0]['highlight_cells']))
        self.assertTrue(any('算出不可' in s for s in r['warnings']))

    def test_partial_dependent_controls_and_zero_residual(self):
        frame=self.frame.copy();frame['年齢複製']=2*frame['年齢'];self.load(frame)
        r=self.analyze(method='correlation',predictors=['介入前','介入後'],controls=['年齢','年齢複製'])
        self.assertIn('完全な線形従属',' '.join(r['warnings']))
        self.assertTrue(np.isnan(self.matrix(r,'偏相関係数行列').iloc[0,1]))
        r=self.analyze(method='correlation',predictors=['年齢複製','介入後'],controls=['年齢'])
        self.assertIn('残差分散が0',' '.join(r['warnings']))
        frame['定数']=1;self.load(frame)
        r=self.analyze(method='correlation',predictors=['介入前','介入後'],controls=['定数'])
        self.assertIn('統御変数が定数',' '.join(r['warnings']))

    def test_partial_insufficient_and_no_controls(self):
        self.load(self.frame.iloc[6:9])
        r=self.analyze(method='correlation',predictors=['介入前','介入後'],controls=['年齢'])
        self.assertIn('標本数不足',' '.join(r['warnings']))
        r=self.analyze(method='correlation',predictors=['介入前','介入後'],controls=[])
        self.assertEqual(len(r['tables']),3)

    def test_brunnermunzel_published_example_and_independent_statsmodels(self):
        from statsmodels.stats.nonparametric import rank_compare_2indep
        a=np.array([1,2,1,1,1,1,1,1,1,1,2,4,1,1],dtype=float)
        b=np.array([3,3,4,3,1,2,3,1,1,5,4],dtype=float)
        output,notes=ext.two_sample_test([('東',a),('西',b)],'brunner_munzel')
        self.assertAlmostEqual(output['検定統計量'],3.1374674823029505,places=12)
        self.assertAlmostEqual(output['p値'],.0057862086661515377,places=12)
        reference=rank_compare_2indep(a,b,use_t=True)
        self.assertAlmostEqual(output['p値'],reference.pvalue,places=12)
        self.assertAlmostEqual(output['検定統計量'],-reference.statistic,places=12)
        self.assertAlmostEqual(output['相対効果（群Bが大きい方向）'],1-reference.prob1,places=12)
        # Independent counting checks ties and direction without using rank sums.
        expected=np.mean(a[:,None]<b)+.5*np.mean(a[:,None]==b)
        self.assertAlmostEqual(output['相対効果（群Bが大きい方向）'],expected)

    def test_two_group_methods_missing_unbalanced_and_quartiles(self):
        for method in ['brunner_munzel','mann_whitney']:
            r=self.analyze(method='group',target='介入後',predictors=['2群'],group_test=method)
            self.assertEqual(r['n'],70)
            table=r['tables'][0]
            self.assertIn('第1四分位数',table['columns'])
            self.assertEqual([row[1] for row in table['rows']],[27,43])
            a=self.frame.loc[self.frame['2群']=='東','介入後'].dropna().to_numpy()
            b=self.frame.loc[self.frame['2群']=='西','介入後'].dropna().to_numpy()
            output=dict(r['tables'][1]['rows'])
            ref=stats.brunnermunzel(a,b) if method=='brunner_munzel' else stats.mannwhitneyu(a,b)
            self.assertAlmostEqual(output['p値'],ref.pvalue)
            self.assertEqual(len(r['graphs']),1)
            self.assertFalse(any('Games' in t['title'] for t in r['tables']))

    def test_two_group_degeneracy_and_exact_mannwhitney(self):
        groups=[('A',np.array([1.,1.,1.])),('B',np.array([1.,1.]))]
        with np.errstate(invalid='ignore',divide='ignore'):
            output,notes=ext.two_sample_test(groups,'brunner_munzel')
        self.assertTrue(np.isnan(output['p値']))
        self.assertEqual(output['相対効果（群Bが大きい方向）'],.5)
        self.assertIn('算出不可',' '.join(notes))
        self.assertIn('10件未満',' '.join(notes))
        output,_=ext.two_sample_test(groups,'mann_whitney')
        self.assertEqual(output['p値'],1)
        a,b=np.array([1.,3.,5.]),np.array([2.,4.,6.,7.])
        output,_=ext.two_sample_test([('A',a),('B',b)],'mann_whitney')
        self.assertEqual(output['計算方法'],'exact')
        self.assertAlmostEqual(output['p値'],stats.mannwhitneyu(a,b,method='exact').pvalue)
        output,_=ext.two_sample_test([('A',a[:1]),('B',b)],'brunner_munzel')
        self.assertTrue(np.isnan(output['p値']))

    def test_group_count_validation_including_missing_only_group(self):
        for test,group in [('brunner_munzel','3群'),('mann_whitney','3群'),('kruskal','2群')]:
            with self.assertRaises(ValueError):core.analyze(dict(method='group',target='介入後',predictors=[group],group_test=test))
        frame=pd.DataFrame({'値':[1.,2.,3.,4.,np.nan], '群':['A','A','B','B','C']})
        self.load(frame)
        self.assertEqual(core.summary()['group_counts']['群']['値'],2)
        for test in ('brunner_munzel', 'mann_whitney'):
            with self.assertRaisesRegex(ValueError, '2値'):
                core.analyze(dict(method='group',target='値',predictors=['群'],group_test=test))

    def test_kruskal_dunn_ties_and_independent_rank_variance_reference(self):
        from statsmodels.stats.multitest import multipletests
        from itertools import combinations
        groups=[('基礎',np.array([1.,2.,2.,3.])),('応用',np.array([2.,4.,4.,5.,6.])),('実践',np.array([4.,6.,7.,7.,8.,9.]))]
        frame=pd.DataFrame({'値':np.concatenate([v for _,v in groups]),'群':np.repeat([n for n,_ in groups],[len(v) for _,v in groups])})
        self.load(frame)
        r=self.analyze(method='group',target='値',predictors=['群'],group_test='kruskal',dunn=True)
        conditions=dict(r['tables'][1]['rows']);reference=stats.kruskal(*[v for _,v in groups])
        self.assertAlmostEqual(conditions['H統計量'],reference.statistic)
        self.assertAlmostEqual(conditions['p値'],reference.pvalue)
        self.assertAlmostEqual(conditions['ε²（H/(N−1)）'],reference.statistic/(len(frame)-1))
        # Independent Dunn formulation: sample variance of pooled midranks,
        # rather than the production tie-count correction term.
        ranked=frame.assign(rank=frame['値'].rank())
        rank_variance=ranked['rank'].var(ddof=1)
        labels=sorted(ranked['群'].unique())
        means=ranked.groupby('群')['rank'].mean();counts=ranked.groupby('群').size()
        zs=[(means[a]-means[b])/np.sqrt(rank_variance*(1/counts[a]+1/counts[b])) for a,b in combinations(labels,2)]
        raw=2*stats.norm.sf(np.abs(zs));adjusted=multipletests(raw,method='holm')[1]
        table=r['tables'][2]
        np.testing.assert_allclose([row[2] for row in table['rows']],zs,rtol=1e-12)
        np.testing.assert_allclose([row[3] for row in table['rows']],raw,rtol=1e-12)
        np.testing.assert_allclose([row[4] for row in table['rows']],adjusted,rtol=1e-12)
        self.assertEqual(table['highlight_rows'],[p<.05 for p in adjusted])

    def test_dunn_not_gated_by_omnibus_and_optional(self):
        self.load(pd.DataFrame({'値':[1,2,3]*3,'群':np.repeat(['A','B','C'],3)}))
        r=self.analyze(method='group',target='値',predictors=['群'],group_test='kruskal',dunn=True)
        self.assertEqual(dict(r['tables'][1]['rows'])['p値'],1)
        self.assertEqual(len(r['tables'][2]['rows']),3)
        r=self.analyze(method='group',target='値',predictors=['群'],group_test='kruskal',dunn=False)
        self.assertEqual(len(r['tables']),2)

    def test_kruskal_all_ties(self):
        self.load(pd.DataFrame({'値':[1]*9,'群':np.repeat(['A','B','C'],3)}))
        r=self.analyze(method='group',target='値',predictors=['群'],group_test='kruskal')
        self.assertIsNone(dict(r['tables'][1]['rows'])['p値'])
        self.assertTrue(all(row[4] is None for row in r['tables'][2]['rows']))
        self.assertIn('全観測値が同じ',' '.join(r['warnings']))

    def test_paired_missing_and_independent_known_exact_enumeration(self):
        from itertools import product
        a=np.array([10.,10.,10.,10.,10.]);b=a+np.array([1.,-2.,3.,4.,5.])
        output,d,notes=ext.paired_test(a,b)
        ranks=stats.rankdata(np.abs(d));total=ranks.sum();observed=output['検定統計量']
        minimums=[min(np.dot(signs,ranks),total-np.dot(signs,ranks)) for signs in product([0,1],repeat=len(d))]
        self.assertEqual(output['計算方法'],'exact')
        self.assertAlmostEqual(output['p値'],np.mean(np.asarray(minimums)<=observed))
        r=self.analyze(method='paired',target='介入前',predictors=['介入後'])
        output=dict(r['tables'][1]['rows'])
        complete=self.frame[['介入前','介入後']].dropna()
        reference=stats.wilcoxon(complete['介入後']-complete['介入前'],method='approx')
        self.assertEqual(output['有効ペア数'],69)
        self.assertEqual(r['excluded'],3)
        self.assertAlmostEqual(output['p値'],reference.pvalue)
        self.assertEqual(len(r['graphs']),2)

    def test_paired_zeros_ties_rounding_and_insufficient(self):
        output,d,notes=ext.paired_test(np.array([.1,.2,.3,1.]),np.array([.2,.3,.4,1.]),decimals=2)
        self.assertEqual(output['計算方法'],'approx')
        self.assertEqual(output['差0のペア数'],1)
        self.assertEqual(output['順位計算のペア数'],3)
        self.assertTrue(output['絶対差の同順位'])
        self.assertAlmostEqual(output['p値'],stats.wilcoxon(d,method='approx').pvalue)
        self.assertIn('丸め',' '.join(notes))
        output,_,notes=ext.paired_test(np.ones(4),np.ones(4))
        self.assertTrue(np.isnan(output['p値']))
        self.assertIn('算出不可',' '.join(notes))
        output,_,_=ext.paired_test(np.ones(1),np.ones(1)*2)
        self.assertTrue(np.isnan(output['p値']))
        with self.assertRaises(ValueError):core.analyze(dict(method='paired',target='介入前',predictors=['2群']))

    def test_paired_plot_sampling_preserves_all_cases(self):
        self.load(pd.DataFrame({'前':np.arange(300.),'後':np.arange(300.)+np.arange(300.)%7}))
        r=self.analyze(method='paired',target='前',predictors=['後'])
        self.assertEqual(r['n'],300)
        self.assertEqual(dict(r['tables'][1]['rows'])['有効ペア数'],300)
        self.assertIn('200ペア',' '.join(r['preprocessing']))

    def test_cramer_v_uncorrected_pearson_and_eta_squared(self):
        frame=pd.DataFrame({'行':['A']*20+['B']*20,'列':['C']*16+['D']*4+['C']*6+['D']*14})
        self.load(frame)
        r=self.analyze(method='cross',target='列',predictors=['行'])
        chi,p,df,_=stats.chi2_contingency(pd.crosstab(frame['行'],frame['列']),correction=False)
        self.assertAlmostEqual(dict(next(t for t in r['tables'] if t['title']=='CramérのV')['rows'])['cramerV'],np.sqrt(chi/40))
        self.assertAlmostEqual(dict(next(t for t in r['tables'] if t['title']=='カイ二乗検定')['rows'])['p_value'],p)
        self.assertIn('Yates補正なし', next(t for t in r['tables'] if t['cross_key']=='chi_squared')['note_after'])

    def test_new_analyses_plot_failure_keeps_tables(self):
        with patch('matplotlib.figure.Figure.savefig',side_effect=RuntimeError('test plot failure')):
            r=self.analyze(method='correlation',predictors=['介入前','介入後'],controls=['年齢'])
        self.assertEqual(len(r['graphs']),0)
        self.assertEqual(len(r['tables']),6)
        self.assertIn('数値結果は保持',' '.join(r['warnings']))


outcome=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(ExtensionTests))
if not outcome.wasSuccessful():raise RuntimeError('Extension tests failed')
