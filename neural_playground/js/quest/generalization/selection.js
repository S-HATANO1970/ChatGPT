import { sampleFields } from '../../visualization/fields.js';
import { styles } from '../training/presets.js';
import { topics } from './presets.js';
import { datasets, evaluate, restore } from './model.js';
import { samples } from './samples.js';
import { button, mapCard } from './visuals.js';

export function selectionView(root) {
  const data = datasets('select')[0];
  const topic = topics.select;
  root.innerHTML = `<h2>${topic.title}</h2>
    <section class="panel quest-section">
      <p>同じ円形データで学習した3モデルです。訓練結果だけならどれを選ぶ？　選んだ理由を考えよう。</p>
      <div class="tr-row tr-actions">${button('reveal','検証データで評価する',true)}
      ${button('adopt','採用モデルを確定する')}${button('again','やり直す')}
      <label hidden>散布図 <select><option value="validation">検証データ</option><option value="train">訓練データ</option></select></label></div>
      <p role="status"></p>
    </section><div class="tr-models"></div><p class="panel quest-section">${topic.hint}</p>`;
  const find = s => root.querySelector(s);
  const action = name => find('[data-do="' + name + '"]');
  let provisional, choice, revealed, fixed;
  const models = samples.map((sample,i) => {
    const network = restore(sample);
    const name = 'モデル' + 'ABC'[i];
    const card = mapCard(find('.tr-models'),name);
    card.el.style.setProperty('--series', styles[i].stroke);
    card.el.querySelector('.ge-note').innerHTML = button('pick' + i,name + 'を選ぶ');
    const pick = action('pick' + i);
    pick.onclick = () => {
      if (!revealed) provisional = name;
      choice = name;
      draw();
    };
    return { network, name, card, pick, fields: sampleFields(network,81), train: evaluate(network,data.train) };
  });
  const select = find('select');
  select.onchange = draw;
  action('reveal').onclick = () => {
    for (const m of models) m.validation = evaluate(m.network,data.validation);
    revealed = true;
    select.value = 'validation';
    draw();
  };
  action('adopt').onclick = () => { fixed = true; draw(); };
  action('again').onclick = () => {
    choice = provisional = undefined;
    fixed = revealed = false;
    draw();
  };
  function draw() {
    action('reveal').disabled = !provisional || revealed;
    action('adopt').disabled = !revealed || fixed;
    select.parentElement.hidden = !revealed;
    find('[role=status]').textContent = '暫定選択　' + (provisional ?? '未選択') +
      (revealed ? (fixed ? '　／　採用確定　' : '　／　検証後の選択（変更可）　') + choice : '');
    models.forEach(m => {
      m.pick.disabled = Boolean(fixed);
      m.pick.setAttribute('aria-pressed',String(choice === m.name));
      m.card.draw(m.fields, data[revealed ? select.value : 'train'],m,revealed ? ['train','validation'] : ['train']);
    });
  }
  return { root, draw, pause() {} };
}
