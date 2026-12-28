CP.history = (initial) => {
  let current = initial;
  const past = [],
    future = [];
  function travel(from, to) {
    if (!from.length) return;
    to.push(current);
    current = { ...from.pop(), settings: current.settings };
  }
  return {
    get data() {
      return current;
    },
    get canUndo() {
      return !!past.length;
    },
    get canRedo() {
      return !!future.length;
    },
    commit(next, render) {
      CP.validate(next);
      if (JSON.stringify(next) === JSON.stringify(current)) return render?.();
      const redo = future.slice();
      past.push(current);
      future.length = 0;
      current = next;
      try {
        render?.();
      } catch (error) {
        current = past.pop();
        future.push(...redo);
        throw error;
      }
      if (past.length > 80) past.shift();
    },
    undo: () => travel(past, future),
    redo: () => travel(future, past),
  };
};
