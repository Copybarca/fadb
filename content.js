(() => {
  const { storage } = globalThis.browser ?? globalThis.chrome;
  const key = 'ad-rule:' + location.hostname;
  const marker = 'data-personal-mail-ad-hidden';

  let rule;
  let hidden = new Set();
  let scheduled = false;
  let revision = 0;

  function findCard(label, body, depth, tags) {
    let element = label;
    for (let level = 0; level <= depth; level++) {
      if (element === body || (tags && element.localName !== tags[level])) return null;
      if (level === depth) return element;
      element = element.parentElement;
    }
  }

  // У выбранного блока сохраняем цепочку тегов от метки до карточки.
  function findCards(body, matches, picked) {
    const manualDepth = Number.isSafeInteger(rule.depth) && rule.depth >= 0;
    const labelRules = picked.filter(item => item.tags);
    if (!manualDepth && labelRules.length === 0) return;

    for (const label of body.querySelectorAll('*')) {
      if (label.children.length || !/^Реклама$/iu.test(label.textContent.trim())) continue;

      if (manualDepth) {
        const card = findCard(label, body, rule.depth);
        if (card) matches.add(card);
      }
      for (const item of labelRules) {
        const card = findCard(label, body, item.tags.length - 1, item.tags);
        if (card) matches.add(card);
      }
    }
  }

  function applyRule() {
    const matches = new Set();
    const body = document.body;

    if (body && rule) {
      const picked = (rule.picked ?? []).filter(item => item.path === location.pathname);
      for (const selector of [rule.selector, ...picked.map(item => item.selector)]) {
        if (!selector) continue;
        for (const element of body.querySelectorAll(selector)) matches.add(element);
      }
      findCards(body, matches, picked);
    }

    for (const element of hidden) {
      if (!matches.has(element)) element.removeAttribute(marker);
    }
    for (const element of matches) {
      if (!element.hasAttribute(marker)) element.setAttribute(marker, '');
    }

    hidden = matches;
  }

  const observer = new MutationObserver(records => {
    const pageChanged = records.some(
      record => record.type !== 'attributes' || record.attributeName !== marker
    );
    if (!pageChanged || scheduled) return;

    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      applyRule();
    });
  });

  function useRule(nextRule) {
    observer.disconnect();
    rule = nextRule;
    applyRule();
    if (rule) {
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true
      });
    }
  }

  storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.hasOwn(changes, key)) return;
    revision++;
    useRule(changes[key].newValue);
  });

  window.addEventListener('popstate', applyRule);
  window.navigation?.addEventListener('currententrychange', applyRule);

  const initialRevision = revision;
  storage.local.get(key).then(values => {
    if (revision === initialRevision) useRule(values[key]);
  }).catch(error => {
    console.error('Ошибка чтения правила скрытия рекламы.', error);
  });
})();
