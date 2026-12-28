import { element, format } from '../presentation.js';
import { ClassificationExperiment } from './classification-experiment.js';
import { direction, find, formula, renderRows, RunControls, signed } from './controls.js';
import { RegressionRun } from './model.js';
import { observations, regression, regressionData } from './presets.js';
import { lossChart, regressionChart } from './regression-plots.js';

function addObservation(root, key, takeaway, nextExperiment) {
  const card = element('section', 'panel quest-section optimization-observation');
  const list = element('ol', '');
  list.append(...observations[key].map(question => element('li', '', question)));
  const summary = element('details', '');
  summary.append(element('summary', '', '実験のまとめ'),
    element('p', '', takeaway), element('p', '', formula));
  summary.append(
    element('p', '', 'MSE は、各点の予測値と実測値の差を二乗して平均した値。'),
    element('p', '', key === 'a'
      ? '重みの勾配は、2 × 平均［(予測値 − 実測値) × x］。'
      : '重みの勾配は、2 × 平均［(予測値 − 実測値) × x］。バイアスの勾配は 2 × 平均［予測値 − 実測値］。'));
  card.append(element('h3', '', '観察のヒント'), list, summary);
  if (nextExperiment) {
    const next = element('button', 'button secondary optimization-next-experiment',
      key === 'a' ? '実験Bへ進む' : '実験Cへ進む');
    next.type = 'button';
    next.addEventListener('click', nextExperiment);
    card.append(next);
  }
  root.append(card);
}

class RegressionExperiment {
  constructor(root, key, nextExperiment) {
    const fitBias = key === 'b';
    this.run = new RegressionRun(fitBias);
    root.append(document.getElementById('optimization-regression-template').content.cloneNode(true));
    this.find = name => find(root, name);
    this.fit = regressionChart('optimization-fit-' + key);
    this.loss = lossChart(fitBias, (w, b) => this.place(w, b));
    this.find('fit-plot').append(this.fit.root);
    this.find('loss-plot').append(this.loss.root);
    this.find('conditions').textContent = regressionData.length + '件の固定データ ／ 単回帰 ／ MSE ／ 学習率 ' +
      format(regression.learningRate) + (fitBias ? '' : ' ／ バイアス b = ' + format(regression.fixedBias) + ' で固定');
    this.find('plot-title').textContent = fitBias ? '損失の等高線図' : '重みと損失の関係';
    this.find('plot-note').textContent = fitBias ? 'クリック・ドラッグで重みとバイアスを設定。矢印は更新方向。' :
      '点線は現在位置での接線。横向きの矢印は重みの更新方向。';

    if (fitBias) {
      const legend = this.find('legend');
      legend.className = 'optimization-loss-key';
      const scale = element('span', 'optimization-loss-scale');
      scale.style.background = 'linear-gradient(90deg, ' + this.loss.legend.colors.join(', ') + ')';
      legend.append('MSE 小 0', scale, '大 ' + format(this.loss.legend.max));
    } else {
      this.find('legend').hidden = true;
    }

    this.weight = this.find('weight');
    this.bias = this.find('bias');
    [this.weight.min, this.weight.max] = regression.weight;
    [this.bias.min, this.bias.max] = regression.bias;
    this.find('bias-label').hidden = !fitBias;
    this.weight.addEventListener('input', () => this.place(this.weight.valueAsNumber, this.run.current.b));
    this.bias.addEventListener('input', () => this.place(this.run.current.w, this.bias.valueAsNumber));

    this.controls = new RunControls(this.find('actions'), regression.interval, {
      step: () => { this.run.step(); this.animate = true; },
      render: () => this.draw(),
      converged: () => this.run.converged,
    });
    this.controls.reset = () => {
      this.controls.cancel();
      this.controls.paused = false;
      this.run.reset();
      this.draw();
    };

    addObservation(root, key, fitBias
      ? '同じ更新前の状態から重みとバイアスの勾配を求めれば、2つのパラメータを同時に更新できる。ニューラルネットワークでも、多数の重みとバイアスをこの考え方で調整する。'
      : '損失関数の勾配を使うと、損失が小さくなる方向が分かる。その方向へ少しずつ重みを更新する方法を勾配降下法という。回帰直線と実測値にずれが残ると、最小のMSEも0より大きい。',
    nextExperiment);
    this.draw();
  }

  place(w, b) {
    this.controls.cancel();
    this.controls.paused = false;
    this.run.place(w, b);
    this.draw();
  }

  draw() {
    const { current, fitBias, history, updates } = this.run;
    const { w, b, loss, dw, db } = current;
    this.weight.valueAsNumber = w;
    this.bias.valueAsNumber = b;
    this.find('weight-value').textContent = format(w);
    this.find('bias-value').textContent = format(b);
    this.find('equation').textContent = 'ŷ = ' + format(w) + 'x ' + (b < 0 ? '− ' : '+ ') +
      format(Math.abs(b)) + '　／　MSE ' + format(loss);
    const rows = [['重み w', format(w)]];
    if (fitBias) rows.push(['バイアス b', format(b)]);
    rows.push(['損失（MSE）', format(loss)], ['重みの勾配', signed(dw)]);
    if (fitBias) rows.push(['バイアスの勾配', signed(db)]);
    else rows.push(['更新方向', direction(dw, regression.gradientTolerance)]);
    rows.push(['更新回数', String(updates)]);
    renderRows(this.find('metrics'), rows);

    const before = history.at(-2);
    this.find('transition').textContent = before
      ? '直前の更新　w ' + format(before.w) + ' → ' + format(w) + '（変化 ' + signed(w - before.w) + '）' +
        (fitBias ? ' ／ b ' + format(before.b) + ' → ' + format(b) + '（変化 ' + signed(b - before.b) + '）' : '') +
        ' ／ MSE ' + format(before.loss) + ' → ' + format(loss)
      : '学習の開始位置をスライダー' + (fitBias ? 'または等高線図' : '') + 'で選べる。';

    this.fit.draw(current);
    this.loss.draw(this.run, this.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.animate = false;
    this.controls.update();
  }

  leave() { this.controls.stop(); }
}

export class OptimizationLab {
  constructor(root) {
    this.root = root;
    this.tabs = [...root.querySelectorAll('[data-opt-tab]')];
    this.tabs.forEach(button => button.addEventListener('click', () => this.open(button.dataset.optTab, true)));
    root.querySelector('#optimization-summary').hidden = false;
    this.open('a');
    window.addEventListener('pagehide', () => this.leave());
  }

  open(key, focus = false) {
    if (this.active !== key) this.leave();
    this.active = key;
    const section = this.root.querySelector('#optimization-' + key);
    this.tabs.forEach(button => {
      const selected = button.dataset.optTab === key;
      button.setAttribute('aria-pressed', String(selected));
      this.root.querySelector('#optimization-' + button.dataset.optTab).hidden = !selected;
    });
    this[key] ??= key === 'c' ? new ClassificationExperiment(section)
      : new RegressionExperiment(section, key, () => this.open(key === 'a' ? 'b' : 'c', true));
    this.draw();
    if (focus) {
      const heading = section.querySelector('h2');
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start' });
    }
  }

  draw() { this[this.active]?.draw(); }
  leave() { this[this.active]?.leave(); }
}

