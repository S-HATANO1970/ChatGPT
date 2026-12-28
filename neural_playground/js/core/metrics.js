export function binaryCrossEntropy(logit, label) {
  // softplus of the logit for the incorrect class, without evaluating log(0).
  const wrongLogit = label === 1 ? -logit : logit;
  return Math.max(0, wrongLogit) + Math.log1p(Math.exp(-Math.abs(wrongLogit)));
}

export function evaluateModel({ network, data, threshold }, includePoints = false) {
  const buffer = network.createBuffer();
  const logits = network.sizes.slice(1).map(size => new Float64Array(size));
  const testSet = new Set(data.test);
  const train = { count: 0, correct: 0, loss: 0 };
  const test = { count: 0, correct: 0, loss: 0 };
  const points = includePoints ? [] : undefined;
  for (const point of data.points) {
    network.forward(point.x1, point.x2, buffer, logits);
    const isTest = testSet.has(point);
    const group = isTest ? test : train;
    const matches = Number(buffer.at(-1)[0] >= threshold) === point.label;
    const loss = binaryCrossEntropy(logits.at(-1)[0], point.label);
    if (!Number.isFinite(loss)) throw new Error('損失が有限値の範囲を超えました。');
    group.count++;
    group.correct += Number(matches);
    group.loss += loss;
    if (points) points.push({ ...point, matches, test: isTest });
  }
  for (const group of [train, test]) {
    group.accuracy = group.count ? group.correct / group.count : null;
    group.loss = group.count ? group.loss / group.count : null;
  }
  return { train, test, points };
}
