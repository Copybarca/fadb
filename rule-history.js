globalThis.RuleHistory = class RuleHistory {
  static limit = 5;

  #rules;
  #past;
  #future;

  constructor(rules = [], saved) {
    this.#rules = rules.slice();
    // После изменения правил старой версией начинаем историю с текущего состояния.
    const history = JSON.stringify(saved?.rules) === JSON.stringify(rules) ? saved : null;
    this.#past = history?.past?.slice(-RuleHistory.limit) ?? [];
    this.#future = history?.future?.slice(-RuleHistory.limit) ?? [];
  }

  get rules() {
    return this.#rules.slice();
  }

  get canUndo() {
    return this.#past.length > 0;
  }

  get canRedo() {
    return this.#future.length > 0;
  }

  record(rules) {
    this.#past.push(this.#rules);
    if (this.#past.length > RuleHistory.limit) this.#past.shift();
    this.#rules = rules.slice();
    this.#future = [];
  }

  undo() {
    if (!this.canUndo) return false;
    this.#future.push(this.#rules);
    this.#rules = this.#past.pop();
    return true;
  }

  redo() {
    if (!this.canRedo) return false;
    this.#past.push(this.#rules);
    this.#rules = this.#future.pop();
    return true;
  }

  snapshot() {
    return { rules: this.#rules, past: this.#past, future: this.#future };
  }
};
