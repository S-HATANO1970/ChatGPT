import { MEMO_FIELDS } from '../core/comparison-files.js';

const seedInput = name => '<input name="' + name + '" type="number" min="0" max="4294967295" step="1" required>';
const rateInput = '<input name="learningRate" type="number" min="0" max="10" step="any" required>';
const batchInput = '<input name="batchSize" type="number" min="1" max="2000" step="1" required>';
const epochInput = name => '<input name="' + name + '" type="number" min="1" max="10000" step="1" required>';
const button = (action, label, primary = false) =>
  '<button type="button" class="button ' + (primary ? 'primary' : 'secondary') + '" data-action="' + action + '">' + label + '</button>';

function modelCard(letter) {
  return `
    <article class="panel comparison-card" data-model="${letter}">
      <div class="panel-heading">
        <h2>モデル${letter}</h2>
        <span class="compare-progress" data-progress></span>
        <span data-transfer>${button('to-single', '単独実験で編集')}</span>
      </div>
      <div class="model-overview">
        <div class="comparison-inputs">入力特徴量 <span data-features></span></div>
        <div data-model-description></div>
        <div data-training-summary></div>
      </div>
      <div class="comparison-network" hidden></div>
      <canvas class="comparison-map" role="img" aria-label="モデル${letter}の分類領域と入力の散布図"></canvas>
      <div class="comparison-card-body">
        <table class="metrics-table compact" aria-label="モデル${letter}の評価値">
          <thead><tr><th scope="col">評価対象</th><th scope="col">損失</th><th scope="col">正解率</th></tr></thead><tbody data-metrics></tbody>
        </table>
        <details class="compare-details" data-model-detail>
          <summary>モデル${letter}の個別条件と操作</summary>
          <div class="compare-actions">
            ${button('local-toggle', '個別に学習')}
            ${button('local-update', '1更新')}
            ${button('local-epoch', '1エポック')}
            ${button('local-reset', 'モデルをリセット')}
          </div>
          <form class="compare-settings" data-model-form>
            <fieldset data-permission="model${letter}">
              <div class="settings-group">
                <label>重み初期化シード${seedInput('weightSeed')}</label>
                <label>初期化方式<select name="initialization"><option value="adaptive">活性化関数に応じて初期化</option><option value="legacy">Phase 01の初期化</option></select></label>
              </div>
              <div class="settings-group">
                <label class="check"><input name="override" type="checkbox"> このモデルの学習率・バッチサイズを指定</label>
                <label>学習率${rateInput}</label>
                <label>バッチサイズ${batchInput}</label>
              </div>
              <div class="settings-group">
                <label>初期パラメータ<select name="parameterSource">
                  <option value="keep">構成と初期化条件が同じなら保持</option>
                  <option value="seed">初期化シードから生成</option>
                  <option value="json">JSONを適用</option>
                </select></label>
                ${button('copy-parameters', '現在の初期値をJSON欄に表示')}
                <button class="button secondary" type="submit">モデル条件を適用</button>
              </div>
              <label class="parameter-json" hidden>初期パラメータのJSON<textarea name="parameters" spellcheck="false"></textarea></label>
              <p class="field-note">モデル条件を適用すると、このモデルの学習回数と履歴を初期化します。</p>
            </fieldset>
          </form>
          <details class="compare-details">
            <summary>層ごとの構造</summary>
            <table class="metrics-table compact" aria-label="モデル${letter}の層ごとのパラメータ数">
              <thead><tr><th scope="col">層</th><th scope="col">入力</th><th scope="col">出力</th><th scope="col">重み</th><th scope="col">バイアス</th><th scope="col">活性化</th></tr></thead>
              <tbody data-layer-table></tbody>
            </table>
          </details>
        </details>
      </div>
    </article>`;
}

export function mountComparison(root) {
  root.innerHTML = `
    <div class="intro comparison-intro">
      <div><h1 tabindex="-1">比較実験</h1><p>同じデータ上で、モデルA・Bの分類境界と学習結果を比べます。</p></div>
      <div class="free-help-actions">
        <button class="button secondary" type="button" data-guide-open="cmp-settings">実験ガイド</button>
        <button class="button secondary" type="button" data-glossary>用語集</button>
      </div>
    </div>
    <section class="panel comparison-controls" aria-labelledby="comparison-heading">
      <div class="panel-heading"><h2 id="comparison-heading">共通実験条件</h2><span class="tag" id="cmp-scenario-label" hidden>シナリオ設定</span></div>
      <div class="comparison-body">
        <fieldset id="cmp-dataset" class="icon-picker" data-permission="common">
          <legend>データ分布</legend>
        </fieldset>
        <p class="common-summary" id="cmp-common-summary"></p>
        <div class="cmp-toolbar">
          <div class="compare-actions">
            ${button('toggle', '両方の学習開始', true)}
            ${button('update', '両方を1更新')}
            ${button('epoch', '両方を1エポック')}
            ${button('reset', '両方をリセット')}
          </div>
          <form id="cmp-target" class="compare-actions">
            <label class="inline-field">停止する累積エポック数 ${epochInput('target')}</label>
            <button type="submit" class="button secondary">指定値まで学習</button>
          </form>
        </div>
        <p id="cmp-sync" class="field-note"></p>
        <p id="cmp-error" class="error" role="alert" hidden></p>
        <p id="cmp-status" class="field-note" role="status" hidden></p>
        <details class="compare-details" id="cmp-settings">
          <summary>共通条件・比較プリセット</summary>
          <form id="cmp-common-form" class="compare-settings">
            <fieldset data-permission="common">
              <div class="settings-group">
                <label>データ数<input name="count" type="number" min="2" max="2000" step="1" required></label>
                <label>ノイズ量<input name="noise" type="number" min="0" max="0.3" step="0.001" required></label>
                <label>学習用の割合 (%)<input name="trainRatio" type="number" min="0" max="100" step="any" required></label>
                <label>データ生成シード${seedInput('seed')}</label>
                <label>分割シード${seedInput('splitSeed')}</label>
              </div>
              <div class="settings-group">
                <label>学習率${rateInput}</label>
                <label>バッチサイズ${batchInput}</label>
                <label>シャッフルシード${seedInput('shuffleSeed')}</label>
                <label>分類しきい値<input name="threshold" type="number" min="0" max="1" step="any" required></label>
                <div class="speed-slider">
                  <label for="cmp-training-speed">学習速度<span class="sr-only">（更新/秒）</span></label>
                  <span class="speed-slider-value" aria-hidden="true"><output id="cmp-training-speed-value" for="cmp-training-speed" aria-live="off"></output> 更新/秒</span>
                  <input id="cmp-training-speed" name="speed" type="range" min="1" max="240" step="1">
                  <div class="speed-slider-limits" aria-hidden="true"><span>1</span><span>240</span></div>
                </div>
                <button type="submit" class="button secondary">共通条件を適用</button>
              </div>
            </fieldset>
          </form>
          <p class="field-note">共通条件を変更すると、両モデルが開始時の重みに戻ります。学習速度だけの変更では履歴を保持します。</p>
          <div class="compare-actions">
            <label class="inline-field">比較プリセット<select id="cmp-preset"></select></label>
            ${button('preset', 'プリセットを読み込む')}
          </div>
          <p class="field-note" id="cmp-preset-note"></p>
          <p class="free-experiment-guide" id="cmp-preset-guide"></p>
        </details>
        <details class="compare-details" id="cmp-transfer">
          <summary>モデルの複製・入れ替え</summary>
          <div class="compare-actions">
            <label class="inline-field">複製する内容<select id="cmp-copy-mode">
              <option value="initial">構成・学習条件と初期値</option>
              <option value="conditions">構成・学習条件</option>
              <option value="current">学習済みの状態と履歴</option>
            </select></label>
            ${button('copy-ab', 'AをBに複製')}
            ${button('copy-ba', 'BをAに複製')}
            ${button('swap', 'A・Bを入れ替え')}
          </div>
          <p class="field-note">同じ初期化シードでも、構成が異なるモデルの初期パラメータは異なります。単独実験で編集した構成は、再登録すると反映されます。共通データは変わりません。</p>
        </details>
      </div>
    </section>
    <section class="compare-display" aria-label="比較図の共通表示設定">
      <div class="compare-actions">
        <label class="check"><input type="checkbox" id="cmp-wide">広域表示</label>
        <label class="inline-field">背景<select id="cmp-background"><option value="probability">予測確率</option><option value="regions">分類領域</option><option value="boundary">分類境界のみ</option></select></label>
        <label class="inline-field">データ点<select id="cmp-points"><option value="all">すべて</option><option value="train">学習用のみ</option><option value="test">テスト用のみ</option><option value="none">表示しない</option></select></label>
        <label class="check"><input type="checkbox" id="cmp-mistakes">誤分類を強調</label>
        <label class="check"><input type="checkbox" id="cmp-network" checked>ネットワーク構造を表示</label>
      </div>
      <div class="result-legend compare-map-legend">
        <span><i class="dot-key class-zero"></i>クラス0</span><span><i class="dot-key class-one"></i>クラス1</span>
        <span>塗りつぶしは学習用、輪郭はテスト用</span>
        <span id="cmp-map-key"></span>
        <span id="cmp-mistake-key" hidden><i class="dot-key error-key"></i>誤分類</span>
      </div>
    </section>
    <div class="comparison-grid">${modelCard('A')}${modelCard('B')}</div>

    <details class="panel comparison-section compare-fold" id="cmp-difference" data-feature="difference">
      <summary>分類結果が異なる領域</summary>
      <div class="comparison-body">
        <p class="field-note"><i class="dot-key disagreement-key"></i> 緑はA・Bの予測クラスが異なる位置、灰色は一致する位置です。</p>
        <canvas id="cmp-difference-map" class="comparison-map" role="img" aria-label="両モデルの予測クラスの不一致"></canvas>
      </div>
    </details>

    <section class="panel comparison-section" data-feature="curves" aria-labelledby="cmp-curve-heading">
      <div class="panel-heading"><h2 id="cmp-curve-heading">学習曲線の比較</h2><span class="tag">横軸はエポック数</span></div>
      <div class="comparison-body">
        <fieldset class="compare-series" id="cmp-series" aria-label="表示する系列">
          ${['A 学習用', 'A テスト用', 'B 学習用', 'B テスト用'].map((label, index) =>
            '<label class="check"><input type="checkbox" data-series="' + index + '" checked><i class="line-key series-' + index + '"></i>' + label + '</label>').join('')}
        </fieldset>
        <div class="curves">
          <figure><figcaption>損失の比較</figcaption><canvas id="cmp-loss" role="img" aria-label="両モデルの学習用とテスト用の損失"></canvas></figure>
          <figure><figcaption>正解率の比較</figcaption><canvas id="cmp-accuracy" role="img" aria-label="両モデルの学習用とテスト用の正解率"></canvas></figure>
        </div>
      </div>
    </section>

    <section class="panel comparison-section" data-feature="table" aria-labelledby="cmp-table-heading">
      <div class="panel-heading"><h2 id="cmp-table-heading">実験条件と結果</h2><span class="tag">条件が異なる行を強調</span></div>
      <div class="comparison-body table-scroll">
        <table class="metrics-table comparison-table">
          <thead><tr><th scope="col">項目</th><th scope="col">モデルA</th><th scope="col">モデルB</th></tr></thead><tbody id="cmp-table"></tbody>
        </table>
      </div>
    </section>

    <details class="panel comparison-section compare-fold" data-feature="repeat" id="cmp-repeat">
      <summary>初期値を変える反復実験</summary>
      <div class="comparison-body">
        <p class="field-note">両モデルに同じ連続した初期化シードを使います。データとシャッフル順序を固定し、各モデルの現在の構成と学習条件で独立に学習します。</p>
        <form id="cmp-repeat-form" class="settings-group">
          <label>試行回数（各モデル）<select name="count"><option>3</option><option>5</option><option>10</option></select></label>
          <label>最初の初期化シード${seedInput('firstSeed')}</label>
          <label>1試行のエポック数${epochInput('epochs')}</label>
          <button type="submit" class="button primary">反復実験を開始</button>
          ${button('repeat-stop', '中止')}
          ${button('repeat-csv', '反復結果のCSV')}
        </form>
        <p id="cmp-repeat-progress" class="field-note" role="status"></p>
        <div id="cmp-trials-result" hidden>
          <div class="curves">
            <figure><figcaption>テスト損失のばらつき</figcaption><div id="cmp-trials-loss"></div></figure>
            <figure><figcaption>テスト正解率のばらつき</figcaption><div id="cmp-trials-accuracy"></div></figure>
          </div>
          <p class="field-note">標準偏差は、平均との差の二乗和を有効試行数で割った値の平方根です。</p>
          <div class="table-scroll"><table class="metrics-table compact" aria-label="反復実験の要約統計量">
            <thead><tr><th scope="col">モデル</th><th scope="col">指標</th><th scope="col">平均</th><th scope="col">最小</th><th scope="col">最大</th><th scope="col">標準偏差</th><th scope="col">有効数</th></tr></thead>
            <tbody id="cmp-trial-summary"></tbody>
          </table></div>
          <div class="table-scroll"><table class="metrics-table compact" aria-label="反復実験の全試行">
            <thead><tr><th scope="col">モデル</th><th scope="col">シード</th><th scope="col">エポック</th><th scope="col">学習損失</th><th scope="col">テスト損失</th><th scope="col">学習正解率</th><th scope="col">テスト正解率</th><th scope="col">結果</th></tr></thead>
            <tbody id="cmp-trial-rows"></tbody>
          </table></div>
        </div>
      </div>
    </details>

    <section class="panel comparison-section" aria-labelledby="cmp-research-heading">
      <div class="panel-heading"><h2 id="cmp-research-heading">実験の保存・引き継ぎ</h2>${button('files', '比較実験のJSONを保存・復元')}</div>
      <div class="comparison-body">
        <details class="compare-details">
          <summary>実験メモ</summary>
          <div class="memo-grid" id="cmp-memo">${Object.entries(MEMO_FIELDS).map(([key, label]) =>
            '<label>' + label + (key === 'title' ? '<input name="title" type="text">' : '<textarea name="' + key + '" rows="2"></textarea>') + '</label>').join('')}</div>
        </details>
        <div class="compare-actions">${button('results-csv', '比較結果のCSV')}${button('history-csv', '学習履歴のCSV')}${button('undo', '直前の条件変更を取り消す')}</div>
        <details class="compare-details">
          <summary>学習シナリオ設定の書き出し</summary>
          <div class="compare-actions">
            <label class="inline-field">シナリオID <input id="cmp-scenario-id" type="text" value="comparison-experiment"></label>
            <label class="check"><input id="cmp-lock" type="checkbox" checked> データ・モデル・反復実験・引き継ぎの操作を固定</label>
            ${button('scenario', 'シナリオJSONを書き出す')}
          </div>
          <p class="field-note">開始時の重み、共通設定、表示、停止条件を書き出します。台本として使う質問や解説はJSONに追記できます。</p>
        </details>
      </div>
    </section>
    <dialog id="cmp-files" aria-labelledby="cmp-files-heading">
      <div class="dialog-heading"><h2 id="cmp-files-heading">比較実験のJSON</h2>${button('close-files', '閉じる')}</div>
      <p>保存した比較実験または学習シナリオのJSONを貼り付けて復元できます。</p>
      <textarea id="cmp-json" aria-label="比較実験またはシナリオのJSON" spellcheck="false"></textarea>
      <p id="cmp-file-error" class="error" role="alert" hidden></p>
      <div class="dialog-actions">${button('download', '比較実験のJSONを保存')}${button('restore', '入力したJSONを復元', true)}</div>
    </dialog>`;
}
