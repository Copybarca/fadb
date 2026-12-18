if (typeof importScripts === 'function') importScripts('rule-address.js', 'rule-history.js');

(() => {
  const { runtime, tabs, storage } = globalThis.browser ?? globalThis.chrome;
  const addresses = globalThis.ruleAddress;
  let writes = Promise.resolve();

  function serialize(operation) {
    const next = writes.then(operation);
    writes = next.catch(() => {});
    return next;
  }

  function pickerKey(tabId) {
    return 'picker:' + tabId;
  }

  async function getPicker(tabId) {
    const key = pickerKey(tabId);
    return (await storage.session.get(key))[key];
  }

  function notify(tabId, message) {
    // Документ может ещё загружаться или уже закрыться.
    return tabs.sendMessage(tabId, message).catch(() => undefined);
  }

  async function finishPicker(tabId, id) {
    await storage.session.remove(pickerKey(tabId));
    await notify(tabId, { type: 'picker-stop', id });
  }

  async function startPicker(tabId) {
    const tab = await tabs.get(tabId);
    const page = addresses.page(tab.url);
    if (!page) return { error: 'На этой странице выбор недоступен.' };

    const previous = await getPicker(tabId);
    if (previous) await finishPicker(tabId, previous.id);

    const id = crypto.randomUUID();
    await storage.session.set({ [pickerKey(tabId)]: { id, page } });
    const answer = await notify(tabId, { type: 'picker-start', id });
    if (answer?.ready) return { ready: true };

    await finishPicker(tabId, id);
    return { error: 'Обновите вкладку и повторите выбор. На защищённых страницах браузера выбор недоступен.' };
  }

  async function readContext(sender) {
    const page = addresses.page(sender.tab?.url);
    if (!page) return { page: null };
    const picker = await getPicker(sender.tab.id);
    return { page, id: picker?.page === page ? picker.id : null };
  }

  async function readHistory(page) {
    const rulesKey = addresses.pagePrefix + page;
    const historyKey = addresses.historyPrefix + page;
    const stored = await storage.local.get([rulesKey, historyKey]);
    const history = new globalThis.RuleHistory(stored[rulesKey], stored[historyKey]);
    return { rulesKey, historyKey, history };
  }

  async function writeHistory({ rulesKey, historyKey, history }) {
    const snapshot = history.snapshot();
    await storage.local.set({ [rulesKey]: snapshot.rules, [historyKey]: snapshot });
  }

  async function saveRule(page, rule) {
    const state = await readHistory(page);
    const { history } = state;
    const rules = history.rules;
    const index = rules.findIndex(item => typeof rule.text === 'string'
      ? typeof item.text === 'string' && addresses.text(item.text) === addresses.text(rule.text)
      : JSON.stringify(item) === JSON.stringify(rule)
    );

    if (index === -1) rules.push(rule);
    else if (JSON.stringify(rules[index]) === JSON.stringify(rule)) return;
    else rules[index] = rule;
    history.record(rules);
    await writeHistory(state);
  }

  async function pageFromTab(message) {
    const tab = await tabs.get(message.tabId);
    const page = addresses.page(tab.url);
    return page === message.page ? page : null;
  }

  async function moveHistory(message, direction) {
    const page = await pageFromTab(message);
    if (!page) return { error: 'Адрес страницы изменился. Откройте окно расширения снова.' };

    const state = await readHistory(page);
    if (!state.history[direction]()) return { changed: false };
    await writeHistory(state);
    return { changed: true };
  }

  async function saveTextRule(message) {
    const text = typeof message.text === 'string' ? message.text.trim() : '';
    const depth = message.depth;
    if (!text || !Number.isSafeInteger(depth) || depth < 0) {
      return { error: 'Введите текст и целую глубину от нуля.' };
    }

    const page = await pageFromTab(message);
    if (!page) {
      return { error: 'Адрес страницы изменился. Откройте окно расширения снова.' };
    }

    await saveRule(page, { text, depth });
    return { saved: true };
  }

  async function savePicked(message, sender) {
    const tabId = sender.tab?.id;
    const frame = addresses.page(sender.url);
    const page = addresses.page(sender.tab?.url);
    const picker = Number.isInteger(tabId) ? await getPicker(tabId) : null;
    if (!frame || !page || picker?.page !== page || picker.id !== message.id) {
      return { error: 'Страница изменилась. Запустите выбор ещё раз.' };
    }

    const { selector, tags } = message.rule ?? {};
    const item = { frame, top: sender.frameId === 0 };
    if (typeof selector === 'string' && selector) item.selector = selector;
    else if (Array.isArray(tags) && tags.length) item.tags = tags;
    else return { error: 'У выбранного блока нет подходящего правила.' };
    await saveRule(page, item);
    await finishPicker(tabId, message.id);
    return { saved: true };
  }

  async function cancelPicker(id, tabId) {
    if (!Number.isInteger(tabId)) return {};
    const picker = await getPicker(tabId);
    if (picker?.id === id) await finishPicker(tabId, id);
    return {};
  }

  async function resetRules() {
    const keys = Object.keys(await storage.local.get(null)).filter(key => addresses.isRuleKey(key));
    if (keys.length) await storage.local.remove(keys);
    return { cleared: true };
  }

  runtime.onMessage.addListener((message, sender, respond) => {
    let operation;
    switch (message?.type) {
      case 'page-context':
        operation = readContext(sender);
        break;
      case 'start-picker':
        operation = serialize(() => startPicker(message.tabId));
        break;
      case 'save-picked':
        operation = serialize(() => savePicked(message, sender));
        break;
      case 'save-text-rule':
        operation = serialize(() => saveTextRule(message));
        break;
      case 'cancel-picker':
        operation = serialize(() => cancelPicker(message.id, sender.tab?.id));
        break;
      case 'undo-rule':
        operation = serialize(() => moveHistory(message, 'undo'));
        break;
      case 'redo-rule':
        operation = serialize(() => moveHistory(message, 'redo'));
        break;
      case 'reset-rules':
        operation = serialize(resetRules);
        break;
      default:
        return;
    }
    operation.then(respond, error => {
      console.error(error);
      respond({ error: 'Операцию не удалось выполнить.' });
    });
    return true;
  });

  tabs.onUpdated.addListener((tabId, changes, tab) => {
    if (changes.url !== undefined) {
      notify(tabId, { type: 'page-changed', page: addresses.page(tab.url) });
    }
    if (changes.url === undefined && changes.status !== 'loading') return;

    serialize(async () => {
      const picker = await getPicker(tabId);
      if (picker && (changes.status === 'loading' || picker.page !== addresses.page(tab.url))) {
        await finishPicker(tabId, picker.id);
      }
    }).catch(console.error);
  });

  tabs.onRemoved.addListener(tabId => {
    serialize(() => storage.session.remove(pickerKey(tabId))).catch(console.error);
  });
})();
