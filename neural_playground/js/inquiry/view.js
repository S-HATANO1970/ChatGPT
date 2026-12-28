import { PARTS, PLANNED_PARTS } from './parts.js?v=06-network';

const THEMES = PARTS.flatMap((part, partIndex) => part.themes.map((theme, themeIndex) => {
  const route = part.id + '/' + theme.id;
  const stages = theme.stages.map((stage, stageIndex) => ({
    ...stage, part, theme, partIndex, themeIndex, stageIndex, route: route + '/' + stage.id,
  }));
  return { route, part, partIndex, theme, themeIndex, stages };
}));
export const STAGES = THEMES.flatMap(item => item.stages);
export const PAGES = THEMES.flatMap(item => item.theme.pageIntro ? [item] : item.stages);

const indexLabel = index => String(index + 1).padStart(2, '0');
const summaryRoute = part => part.id + '/summary';
export const SUMMARY_PARTS = Object.fromEntries(PARTS.slice(1).map(part => [summaryRoute(part), part]));
const button = (route, label, primary = false) =>
  '<button class="button ' + (primary ? 'primary' : 'secondary') +
  '" type="button" data-inquiry-route="' + route + '">' + label + '</button>';

export function inquiryOverview() {
  return `<header class="course-intro">
    <h1 tabindex="-1">探究コース</h1>
    <p>速習コースで学んだことを使って、分類境界を設計し、モデルを比較します。予想を立て、条件を変え、結果をもとに説明してみましょう。</p>
  </header>
  ${PARTS.map((part, partIndex) => `<section class="inquiry-overview-part">
    <h2>Part ${partIndex + 1}　${part.title}</h2>
    <p class="course-note">目安 ${part.minutes}</p>
    <div class="inquiry-overview-grid">${part.themes.map((theme, themeIndex) => `
      <article class="panel inquiry-stage-list">
        <h3>${theme.pageIntro ? button(part.id + '/' + theme.id, 'Theme ' + indexLabel(themeIndex) + '　' + theme.title) :
          'Theme ' + indexLabel(themeIndex) + '　' + theme.title}</h3>
        ${theme.pageIntro ? '' : '<ol>' + theme.stages.map((stage, stageIndex) => '<li>' +
          button(part.id + '/' + theme.id + '/' + stage.id, 'Stage ' + indexLabel(stageIndex) + '　' + stage.title) +
          '</li>').join('') + '</ol>'}
      </article>`).join('')}</div>
  </section>`).join('')}
  ${PLANNED_PARTS.length ? `<details class="panel course-details"><summary>今後のPart</summary>
    <ul>${PLANNED_PARTS.map((title, index) => '<li>Part ' + (PARTS.length + index + 1) + '　' + title + '</li>').join('')}</ul>
  </details>` : ''}`;
}

export function inquiryStage(stage) {
  const index = STAGES.indexOf(stage);
  const previous = stage.part === STAGES[index - 1]?.part ? STAGES[index - 1] : null;
  const next = stage.part === STAGES[index + 1]?.part ? STAGES[index + 1] : null;
  return `<header class="course-lesson-heading">
    ${pageNavigation(stage)}
    <p class="course-position">Part ${stage.partIndex + 1}　${stage.part.title} ／ Theme ${indexLabel(stage.themeIndex)}　${stage.theme.title} ／ Stage ${indexLabel(stage.stageIndex)}</p>
    <h1 tabindex="-1">${stage.title}</h1>
  </header>
  <section class="course-activity" aria-label="実験">
    <div class="course-question"><h2>${stage.question}</h2>
      <button type="button" class="button secondary" data-inquiry-reset>実験をリセット</button>
    </div>
    <p class="inquiry-conditions">${stage.conditions}</p>
    <div data-inquiry-activity></div>
  </section>
  ${reflection(stage)}
  <footer class="course-navigation"><div class="course-footer">
    <div>${previous ? button(previous.route, '前のStageへ') : button('overview', '学習課題一覧へ')}</div>
    <div>${next ? button(next.route, '次のStageへ', true) : button(summaryRoute(stage.part), 'Part ' + (stage.partIndex + 1) + 'のまとめへ', true)}</div>
  </div></footer>`;
}

function pageNavigation(page) {
  return `<div class="course-lesson-nav">
    ${button('overview', '学習課題一覧')}
    <label class="inline-field">${page.stages ? '学習課題に移動' : 'Stageに移動'} <select data-inquiry-picker>
      ${PARTS.map((part, partIndex) => '<optgroup label="Part ' + (partIndex + 1) + '　' + part.title + '">' +
        PAGES.filter(item => item.part === part).map(item => {
          const label = item.stages ? '　' + item.theme.title : '・Stage ' + indexLabel(item.stageIndex) + '　' + item.title;
          return '<option value="' + item.route + '"' + (item === page ? ' selected' : '') +
            '>Theme ' + indexLabel(item.themeIndex) + label + '</option>';
        }).join('') + '</optgroup>').join('')}
    </select></label>
  </div>`;
}

function reflection(stage, heading = 'h2') {
  return `
  <section class="course-reflection" aria-label="観察と考察">
    <div class="course-observation"><${heading}>観察・考察のポイント</${heading}><p>${stage.observe}</p></div>
    <div class="inquiry-reflection-grid">
      <details class="panel course-details"><summary>ヒント</summary>
        ${stage.hints.map((hint, index) => '<details class="inquiry-hint"><summary>ヒント ' + (index + 1) +
          '</summary><p>' + hint + '</p></details>').join('')}
      </details>
      <details class="panel course-details"><summary>実験メモ（任意）</summary>
        <div class="inquiry-notes">
          <label>実験前の予想<textarea rows="2" data-inquiry-note="prediction"></textarea></label>
          <label>観察した結果<textarea rows="2" data-inquiry-note="observation"></textarea></label>
          <label>考察<textarea rows="2" data-inquiry-note="reflection"></textarea></label>
        </div>
        <p>メモはこのタブに保持します。</p>
      </details>
    </div>
    <details class="panel course-details"><summary>${stage.layers ? '層の役割を振り返る' : '結果を振り返る'}</summary><p>${stage.takeaway}</p></details>
  </section>`;
}

export function inquiryTheme(page) {
  const { part, partIndex, theme, themeIndex, stages } = page;
  const index = PAGES.indexOf(page);
  const previous = PAGES[index - 1];
  const next = PAGES[index + 1];
  const hasSummary = themeIndex === part.themes.length - 1;
  return `<header class="course-lesson-heading">
    ${pageNavigation(page)}
    <p class="course-position">Part ${partIndex + 1}　${part.title} ／ Theme ${indexLabel(themeIndex)}</p>
    <h1 tabindex="-1">${theme.title}</h1>
    <p>${theme.pageIntro}</p>
  </header>
  ${theme.networkLab ? `
    <div data-inquiry-activity></div>
    <section class="inquiry-theme-summary" data-network-summary>
      <h2 tabindex="-1">${theme.title} · 振り返り</h2>
      <ol class="network-summary-flow" aria-label="分類までの流れ">
        <li>入力データ</li><li>隠れ層で特徴を作る</li><li>出力層で特徴を組み合わせる</li><li>最終的な分類</li>
      </ol>
      <p>入力の特徴を隠れ層が反応に変え、出力層がその反応を組み合わせて分類します。次のテーマでは、層やニューロンの数がこの表現にどう関わるかを調べます。</p>
    </section>` : `<nav class="inquiry-theme-links" aria-label="このテーマの内容">
    ${stages.map(stage => button(stage.route, stage.title)).join('')}
    ${hasSummary ? button('summary', 'Part 1のまとめ') : ''}
  </nav>
  ${stages.map(stage => `<section class="inquiry-theme-experiment" data-inquiry-section="${stage.route}" aria-labelledby="inquiry-${stage.id}">
    <div class="course-question">
      <h2 id="inquiry-${stage.id}" tabindex="-1">${stage.title}</h2>
      <button type="button" class="button secondary" data-inquiry-reset aria-label="${stage.title}の実験をリセット">実験をリセット</button>
    </div>
    <p class="inquiry-experiment-question">${stage.question}</p>
    ${stage.concept ? '<p class="inquiry-concept">' + stage.concept + '</p>' : ''}
    ${stage.layers ? `<dl class="inquiry-layer-settings">
      <div><dt>変える</dt><dd>${stage.layers.change}</dd></div>
      <div><dt>固定する</dt><dd>${stage.layers.fixed}</dd></div>
    </dl>` : ''}
    <p class="inquiry-conditions">${stage.conditions}</p>
    <div data-inquiry-activity></div>
    ${reflection(stage, 'h3')}
  </section>`).join('')}`}
  ${hasSummary ? `<section class="inquiry-theme-summary" data-inquiry-section="summary" aria-labelledby="inquiry-part-one-summary">
    <h2 id="inquiry-part-one-summary" tabindex="-1">Part 1のまとめ</h2>
    <p>${part.summaryIntro}</p>
    ${summaryCards(part, 'Part 1', 'h3')}
    <p class="inquiry-ending">${part.ending}</p>
  </section>` : ''}
  <footer class="course-navigation"><div class="course-footer">
    <div>${previous?.part === part ? button(previous.route, 'Theme ' + indexLabel(previous.themeIndex) + 'へ') : button('overview', '学習課題一覧へ')}</div>
    <div>${next?.part === part ? button(next.route, 'Theme ' + indexLabel(next.themeIndex) + 'へ', true) : button(next.route, 'Part ' + (partIndex + 2) + 'へ', true)}</div>
  </div></footer>`;
}

function summaryCards(part, title, heading) {
  return `<section class="course-summary-grid" aria-label="${title}の振り返り">
    ${part.summary.map(([title, body]) => `<article class="panel course-summary-card"><${heading}>${title}</${heading}><p>${body}</p></article>`).join('')}
  </section>`;
}

export function inquirySummary(part) {
  const index = PARTS.indexOf(part);
  const title = 'Part ' + (index + 1);
  const previous = STAGES.findLast(stage => stage.part === part);
  const next = STAGES.find(stage => stage.part === PARTS[index + 1]);
  return `<header class="course-intro">
    <h1 tabindex="-1">${title + '　' + part.title + ' · まとめ'}</h1>
    <p>${part.summaryIntro}</p>
  </header>
  ${summaryCards(part, title, 'h2')}
  <p class="inquiry-ending">${part.ending}</p>
  <div class="course-summary-actions">${button(previous.route, '前のStageへ')}${button('overview', '学習課題一覧へ')}
    ${next ? button(next.route, 'Part ' + (index + 2) + 'へ', true) : ''}
  </div>
  `;
}
