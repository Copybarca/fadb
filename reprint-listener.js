globalThis.ReprintListener = class ReprintListener {
  #document;
  #observer;
  #rule;
  #hidden = new Set();
  #hasCssSelectors = false;
  #marker = 'data-personal-mail-ad-hidden';

  constructor(document) {
    this.#document = document;
    this.#observer = new MutationObserver(records => {
      if (records.some(record => this.#affectsMatches(record))) this.refresh();
    });
  }

  setRule(rule) {
    this.#observer.disconnect();
    this.#rule = rule;
    this.refresh();

    if (rule) {
      this.#observer.observe(this.#document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true
      });
    }
  }

  refresh() {
    const matches = this.#findMatches();

    for (const element of this.#hidden) {
      if (!matches.has(element)) element.removeAttribute(this.#marker);
    }
    for (const element of matches) {
      if (!element.hasAttribute(this.#marker)) element.setAttribute(this.#marker, '');
    }

    this.#hidden = matches;
  }

  #affectsMatches(record) {
    if (record.type !== 'attributes') return true;
    if (record.target.hasAttribute('data-personal-picker-ui')) return false;

    if (record.attributeName === this.#marker) {
      // Добавление нашей метки не меняет совпадения. Снятие метки сайтом требует проверки.
      return this.#hidden.has(record.target) && !record.target.hasAttribute(this.#marker);
    }

    return this.#hasCssSelectors;
  }

  #findMatches() {
    const matches = new Set();
    const body = this.#document.body;
    this.#hasCssSelectors = false;
    if (!body || !this.#rule) return matches;

    const path = this.#document.location.pathname;
    const picked = (this.#rule.picked ?? []).filter(item => item.path === path);
    const selectors = [this.#rule.selector, ...picked.map(item => item.selector)].filter(Boolean);
    this.#hasCssSelectors = selectors.length > 0;
    for (const selector of selectors) {
      for (const element of body.querySelectorAll(selector)) matches.add(element);
    }

    const depth = this.#rule.depth;
    const manualDepth = Number.isSafeInteger(depth) && depth >= 0;
    const labelRules = picked.filter(item => item.tags?.length);
    const textRules = new Map(picked
      .filter(item => typeof item.text === 'string' && Number.isSafeInteger(item.depth) && item.depth >= 0)
      .map(item => [globalThis.ruleAddress.text(item.text), item.depth]));
    if (!manualDepth && labelRules.length === 0 && textRules.size === 0) return matches;

    for (const label of body.querySelectorAll('*')) {
      const hasChildren = label.children.length > 0;
      if (hasChildren && (textRules.size === 0 || ![...label.childNodes].some(
        node => node.nodeType === 3 && node.textContent.trim()
      ))) continue;

      const text = label.textContent.trim();
      const textDepth = textRules.size ? textRules.get(globalThis.ruleAddress.text(text)) : undefined;
      if (textDepth !== undefined) {
        const card = this.#findCard(label, body, textDepth);
        if (card) matches.add(card);
      }

      if (hasChildren || !/^Реклама$/iu.test(text)) continue;
      if (manualDepth) {
        const card = this.#findCard(label, body, depth);
        if (card) matches.add(card);
      }
      for (const item of labelRules) {
        const card = this.#findCard(label, body, item.tags.length - 1, item.tags);
        if (card) matches.add(card);
      }
    }

    return matches;
  }

  #findCard(label, body, depth, tags) {
    let element = label;
    for (let level = 0; level <= depth; level++) {
      if (element === body || (tags && element.localName !== tags[level])) return null;
      if (level === depth) return element;
      element = element.parentElement;
    }
  }
};
