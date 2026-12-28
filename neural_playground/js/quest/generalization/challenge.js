import { featureDefinitions } from '../../core/input-features.js';
import { MAX_LAYERS, MAX_NEURONS } from '../../core/neural-network.js';
import { ACTIVATIONS } from '../../core/activations.js';
import { sampleFields } from '../../visualization/fields.js';
import { CompactNetworkView } from '../../visualization/compact-network-view.js';
import { challenge, rates } from './presets.js';
import { restore } from './model.js';
import { Task } from './task.js';
import { button, curve, describe, legend, mapCard, options, pairView, percent, loss } from './visuals.js';

function builder(session) {
  const { find, study } = session;
  const range = n => Array.from({length:n},(_,i) => i+1);
  find('.ge-condition').innerHTML = `
    <p>円形・訓練${study.groups[0].train.length}件・検証${study.groups[0].validation.length}件。条件を変えると学習は最初からです。保存した候補は残ります。</p>
    <fieldset class="ge-editor"><legend>ネットワークを構築</legend>
      <div class="tr-row ge-features"><strong>入力</strong>
      ${featureDefinitions.map(f => '<label title="' + f.description + '"><input type="checkbox" value="' + f.id + '">' + f.label + '</label>').join('')}
      ${button('clearInputs','入力を全解除')}</div>
      <div class="tr-row">
        <label>隠れ層数 <select class="ge-depth">${options([0,...range(MAX_LAYERS)])}</select></label>
        <div class="tr-row ge-widths"></div>
        <label>活性化関数 <select class="ge-act">${options(Object.keys(ACTIVATIONS))}</select></label>
        <label>学習率 <select class="ge-rate">${options(rates)}</select></label>
      </div>
      <div class="quest-structure-thumbnail"></div>
    </fieldset>`;
  const editor = find('.ge-editor');
  const inputs = [...editor.querySelectorAll('input')];
  const depth = find('.ge-depth');
  const activation = find('.ge-act');
  const rate = find('.ge-rate');
  const widths = find('.ge-widths');
  const structure = new CompactNetworkView(editor.querySelector('.quest-structure-thumbnail'),'');
  function show(config) {
    session.emptyInputs = !config.features.length;
    session.action('clearInputs').disabled = session.emptyInputs;
    inputs.forEach(el => el.checked = config.features.includes(el.value));
    activation.value = config.activation;
    rate.value = config.rate;
    depth.value = config.layers.length;
    activation.disabled = !config.layers.length;
    widths.innerHTML = config.layers.map((n,i) =>
      '<label>H' + (i+1) + ' <select>' + options(range(MAX_NEURONS)) + '</select></label>').join('');
    [...widths.querySelectorAll('select')].forEach((el,i) => el.value = config.layers[i]);
    structure.update([config.features.length,...config.layers,1],!session.emptyInputs);
  }
  function applySelection() {
    const features = inputs.filter(el => el.checked).map(el => el.value);
    const sizes = [...widths.querySelectorAll('select')].map(el => Number(el.value));
    const layers = Array.from({ length: Number(depth.value) },(_,i) => sizes[i] ?? 4);
    const config = { ...challenge, layers, features, activation: activation.value, rate: Number(rate.value) };
    show(config);
    if (!features.length) return session.pause();
    session.reset(config);
  }
  session.action('clearInputs').onclick = () => {
    inputs.forEach(el => el.checked = false);
    applySelection();
  };
  editor.onchange = applySelection;
  show(challenge);
  return show;
}

export function challengeView(session) {
  const { study, find, action } = session;
  const task = new Task(study.groups[0]);
  const show = builder(session);
  find('.ge-content').innerHTML = `
    <div class="tr-row ge-switch">${button('save','候補として保存',true)}<strong class="ge-current"></strong></div>
    <div class="ge-pair"></div>
    <section class="panel quest-section tr-chart"><div class="tr-row">${legend}</div><canvas aria-label="学習中のモデルの損失"></canvas></section>
    <section class="panel quest-section ge-choices">
      <h3>候補の比較 ／ 最大5件</h3><p>このページを開いている間、保存したモデルを比較できます。試行を選ぶと下に検証時の境界を再現します。</p>
      <div class="ge-table"></div><div class="ge-preview ge-two"></div>
      <p>ここから先は最終評価です。テスト結果を見てモデルを選び直すと、このデータは独立した最終評価用データではなくなります。</p>
      ${button('commit','採用モデルを確定する',true)}
    </section>
    <section class="panel quest-section ge-final">
      <h3>テストデータによる最終評価</h3>
      <p role="status"></p>
      ${button('test','テストデータで最終評価する',true)}
      <div class="ge-report ge-two"></div>
      ${button('restart','新しいテストデータで再挑戦')}
    </section>`;
  const pair = pairView(find('.ge-pair'));
  const table = find('.ge-table');
  const preview = find('.ge-preview');
  const report = find('.ge-report');
  const choiceCard = mapCard(preview,'候補の検証結果');
  const testCard = mapCard(report,'テストデータ');
  report.insertAdjacentHTML('beforeend','<div class="ge-summary"></div>');
  const model = () => study.models[0];
  let previous;

  function candidates() {
    table.innerHTML = task.candidates.length ? `<table><thead><tr><th>選択</th><th>構成・学習条件</th>
      <th>訓練正解率／損失</th><th>検証正解率／損失</th><th></th></tr></thead><tbody>` +
      task.candidates.map((c,i) => `<tr><td>${button('choose'+i,c.name)}</td><td>${describe(c)}</td>
      <td>${percent(c.train.accuracy)} ／ ${loss(c.train.loss)}</td>
      <td>${percent(c.validation.accuracy)} ／ ${loss(c.validation.loss)}</td>
      <td>${button('remove'+i,'削除')}</td></tr>`).join('') + '</tbody></table>' : '<p>学習後に候補を保存しましょう。</p>';
    task.candidates.forEach((c,i) => {
      const choose = action('choose'+i);
      choose.setAttribute('aria-pressed',String(task.chosen === c));
      choose.onclick = () => { task.chosen = c; candidates(); session.draw(); };
      action('remove'+i).onclick = () => {
        task.candidates.splice(i,1);
        if (task.chosen === c) task.chosen = null;
        candidates();
        session.draw();
      };
    });
  }

  action('save').onclick = () => {
    session.pause(false);
    task.save(model());
    candidates();
    session.draw();
  };
  action('commit').onclick = () => {
    session.pause(false);
    task.adopt();
    session.locked = true;
    session.draw();
  };
  action('test').onclick = () => {
    task.finish();
    session.draw();
  };
  action('restart').onclick = () => {
    task.restart();
    session.locked = false;
    previous = null;
    show(challenge);
    candidates();
    session.reset(challenge);
  };
  candidates();

  session.render = () => {
    const m = model();
    const { chosen, adopted, result } = task;
    const locked = Boolean(adopted);
    find('.ge-settings').hidden = locked;
    find('.ge-editor').disabled = locked;
    table.querySelectorAll('button').forEach(b => b.disabled = locked);
    find('.ge-choices').hidden = locked;
    for (const selector of ['.ge-switch','.ge-pair','.tr-chart']) find(selector).hidden = locked || session.emptyInputs;
    action('save').disabled = locked || session.emptyInputs || !m.updates || m.failed || task.candidates.length >= 5;
    action('commit').disabled = !chosen || locked;
    action('test').disabled = !locked || Boolean(result);
    action('restart').hidden = !result;
    find('.ge-final p').textContent = result ? '最終評価が完了しました。この試行は終了です。' : locked ?
      '採用確定　' + adopted.name + ' ／ ' + describe(adopted) :
      '🔒 モデルが決定するまで、このデータによる評価は行いません。';
    preview.hidden = !chosen || locked;
    report.hidden = !result;
    if (result) {
      testCard.draw(sampleFields(restore(result),95),result.points,result,['train','validation','test']);
      find('.ge-summary').innerHTML = `<h3>採用モデル　${result.name}</h3><p>${describe(result)}</p>
        <p>テスト ${result.test.count}件 ／ 保存した試行 ${task.serial}件</p>
        <h3>振り返り</h3><p>何回構築し直し、どの条件を変更した？　最後にこのモデルを採用した理由は？</p>`;
    }
    if (locked) return;
    find('.ge-current').textContent = '現在の構成 ／ パラメータ ' + m.parameterCount + '個';
    if (!session.emptyInputs) {
      pair(m.network,m.data,m.history.at(-1));
      curve(find('.tr-chart canvas'),m.history);
    }
    if (chosen && (previous !== chosen || !session.running)) {
      choiceCard.draw(sampleFields(restore(chosen),95),task.data.validation,chosen,['train','validation'],{caption: chosen.name});
      previous = chosen;
    }
  };
}
