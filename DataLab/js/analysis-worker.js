"use strict";

importScripts("./stat-math.js", "./classifiers.js?v=models11", "./data-core.js?v=effects20");
const session = DataLabCore.createSession();

self.addEventListener("message", ({ data: { id, method, args } }) => {
  try {
    const result = session[method](...args);
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error.message || String(error) });
  }
});
