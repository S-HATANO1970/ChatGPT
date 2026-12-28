import { evaluateModel } from '../core/metrics.js';
import { DecisionMap } from '../visualization/decision-map.js?v=05d';
import { GRID_SIZE, sampleFields } from '../visualization/fields.js';
import { THEMES, TAKEAWAYS } from './themes.js';

export const classLegend = `
  <div class="course-legend">
    <span><i class="dot-key course-blue"></i>実際は青</span>
    <span><i class="dot-key course-orange"></i>実際はオレンジ</span>
    <span><i class="line-key boundary"></i>分類境界</span>
    <span><i class="dot-key error-key"></i>誤分類</span>
    <span>背景色はモデルの予測</span>
  </div>`;

export function accuracyText(correct, count) {
  return count ? (correct / count * 100).toFixed(1) + '%' : '—';
}

export function formatLoss(loss) {
  return loss === null ? '—' : loss.toFixed(3);
}

export class CoursePlot {
  constructor(canvas, maxSide = 370) {
    this.map = new DecisionMap(canvas, { maxSide });
  }

  draw(state, { revision = 0, points = 'all', distinguishTest = false, decorate } = {}) {
    if (this.state !== state || this.revision !== revision) {
      this.state = state;
      this.revision = revision;
      this.metrics = evaluateModel(state, true);
      this.map.update(sampleFields(state.network, GRID_SIZE, false), state.threshold, 'regions');
    }
    const filtered = points === 'all' ? this.metrics.points :
      this.metrics.points.filter(point => point.test === (points === 'test'));
    const selected = decorate ? filtered.map(decorate) : filtered;
    this.map.draw(distinguishTest ? selected : selected.map(point => ({ ...point, test: false })), true);
    return this.metrics;
  }
}

export function overviewMarkup() {
  return `
    <div class="course-intro">
      <p class="course-kicker">速習コース</p>
      <h1 tabindex="-1">ニューラルネットワークの働きを体験しよう</h1>
      <p>青とオレンジのデータを分類する実験を通して、ニューラルネットワークがどのような処理を行い、どのように学習するのかを理解します。難しい数学やプログラミングの知識は必要ありません。</p>
      <div class="course-start"><button type="button" class="button primary" data-course-theme="0">テーマ1から始める</button>
        <span>約${THEMES.reduce((minutes, theme) => minutes + theme.minutes, 0)}分 · ${THEMES.length}テーマ</span></div>
    </div>
    <section aria-labelledby="course-list">
      <h2 id="course-list" class="course-section-heading">テーマ一覧</h2>
      <ol class="course-topics">
        ${THEMES.map((theme, index) => `<li><button type="button" class="course-topic panel" data-course-theme="${index}">
          <span class="course-topic-number">${index + 1}</span>
          <span><strong>${theme.title}</strong><span class="course-topic-goal">${theme.goal}</span></span>
          <span class="course-topic-time">約${theme.minutes}分</span>
        </button></li>`).join('')}
      </ol>
    </section>`;
}

export function lessonMarkup(theme, index) {
  return `
    <header class="course-lesson-heading">
      <div class="course-lesson-nav">
        <button type="button" class="button secondary" data-course-route="overview">テーマ一覧</button>
        <label class="inline-field">テーマに移動<select data-course-picker>
          ${THEMES.map((item, number) => `<option value="${number}" ${index === number ? 'selected' : ''}>${number + 1}｜${item.title}</option>`).join('')}
        </select></label>
      </div>
      <div class="course-position">テーマ ${index + 1} / ${THEMES.length} <span>約${theme.minutes}分</span></div>
      <h1 tabindex="-1">${theme.title}</h1>
      <p>${theme.intro}</p>
    </header>
    <section class="course-activity" aria-label="実験">
      <div class="course-question">
        <h2>${theme.question}</h2>
        <button type="button" class="button secondary" data-course-reset>実験をリセット</button>
      </div>
      <div data-course-activity></div>
    </section>
    <section class="course-reflection" aria-label="観察と振り返り">
      <div class="course-observation">
        <h2>観察のポイント</h2><p>${theme.observe}</p>
      </div>
      <details class="panel course-details" ${theme.kind === 'evaluation' ? 'data-after-evaluation hidden' : ''}>
        <summary>結果を振り返る</summary>
        <p>${theme.takeaway}</p>
      </details>
      ${theme.quiz ? `<details class="panel course-details">
        <summary>理解を確かめる</summary>
        <p>${theme.quiz.question}</p>
        <div class="course-choices" role="group" aria-label="${theme.quiz.question}">
          ${theme.quiz.choices.map((choice, number) => `<button type="button" class="button secondary" aria-pressed="false" data-course-choice="${number}">${choice}</button>`).join('')}
        </div>
        <p class="course-feedback" data-course-feedback role="status" hidden></p>
      </details>` : ''}
      <div class="course-transfer-actions">
        <button type="button" class="button secondary" data-course-transfer hidden>${['depth', 'evaluation'].includes(theme.kind) ?
          'この条件を比較実験で開く' : 'このモデルを単独実験で開く'}</button>
      </div>
    </section>
    <footer class="course-navigation">
      <p class="course-next-note" data-course-next-note ${theme.next && theme.kind !== 'neurons' ? '' : 'hidden'}>${theme.next ?? ''}</p>
      <div class="course-footer">
        <div>
          ${index ? `<button type="button" class="button secondary" data-course-back data-course-theme="${index - 1}">前のテーマへ</button>` :
            '<button type="button" class="button secondary" data-course-route="overview">テーマ一覧へ</button>'}
          ${theme.kind === 'neurons' ? '<button type="button" class="button secondary" data-stage-back hidden>前のステージへ</button>' : ''}
        </div>
        <div>
          ${index < THEMES.length - 1 ? `<button type="button" class="button primary" data-course-next data-course-theme="${index + 1}" ${theme.kind === 'neurons' ? 'hidden' : ''}>次のテーマへ</button>` :
            '<button type="button" class="button primary" data-course-route="summary">コースのまとめへ</button>'}
          ${theme.kind === 'neurons' ? '<button type="button" class="button primary" data-stage-next>次のステージへ</button>' : ''}
        </div>
      </div>
    </footer>`;
}

export function summaryMarkup() {
  return `
    <div class="course-intro course-summary">
      <p class="course-kicker">速習コース</p>
      <h1 tabindex="-1">実験でわかったこと</h1>
      <p>分類する仕組みと、学習の結果を確かめる視点を振り返りましょう。</p>
    </div>
    <section class="course-summary-grid" aria-label="学習のまとめ">
      ${TAKEAWAYS.map(([title, details]) => `<article class="panel course-summary-card"><h2>${title}</h2><p>${details}</p></article>`).join('')}
    </section>
    <div class="course-summary-actions">
      <button type="button" class="button primary" data-course-route="overview">テーマ一覧で復習</button>
      <button type="button" class="button secondary" data-course-mode="single">単独実験へ</button>
      <button type="button" class="button secondary" data-course-mode="comparison">比較実験へ</button>
    </div>`;
}
