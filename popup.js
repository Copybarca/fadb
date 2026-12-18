(() => {
  const { runtime, storage, tabs } = globalThis.browser ?? globalThis.chrome;
  const addresses = globalThis.ruleAddress;
  const page = document.querySelector('#page');
  const pick = document.querySelector('#pick');
  const reset = document.querySelector('#reset');
  const undo = document.querySelector('#undo');
  const redo = document.querySelector('#redo');
  const list = document.querySelector('#rules');
  const empty = document.querySelector('#empty');
  const status = document.querySelector('#status');
  const textForm = document.querySelector('#text-rule');
  const textControls = textForm.querySelector('fieldset');
  const textInput = document.querySelector('#rule-text');
  const depthInput = document.querySelector('#rule-depth');
  let currentPage;
  let tabId;
  let hasSavedRules = false;
  let canUndo = false;
  let canRedo = false;
  let busy = false;
  let revision = 0;

  function updateButtons() {
    const unavailable = busy || !Number.isInteger(tabId);
    pick.disabled = textControls.disabled = unavailable;
    undo.disabled = unavailable || !canUndo;
    redo.disabled = unavailable || !canRedo;
    reset.disabled = busy || !hasSavedRules;
  }

  async function loadRules() {
    const currentRevision = ++revision;
    const stored = await storage.local.get(null);
    if (currentRevision !== revision) return;
    const entries = [];

    for (const [key, value] of Object.entries(stored)) {
      if (key.startsWith(addresses.pagePrefix)) {
        const address = key.slice(addresses.pagePrefix.length);
        for (const item of value) entries.push({ address, ...item });
      } else if (key.startsWith(addresses.legacyPrefix)) {
        const host = key.slice(addresses.legacyPrefix.length);
        if (value.selector) entries.push({ address: host, selector: value.selector });
        if (Number.isSafeInteger(value.depth)) entries.push({ address: host, depth: value.depth });
        for (const item of value.picked ?? []) entries.push({ address: host + item.path, ...item });
      }
    }

    list.replaceChildren(...entries.map(item => {
      const line = document.createElement('li');
      line.textContent = item.address;
      if (typeof item.text === 'string') {
        line.textContent = item.text + ', глубина ' + item.depth;
        const scope = document.createElement('small');
        scope.textContent = item.address;
        line.append(scope);
      }
      line.title = item.selector || item.tags?.join(' > ') || 'Глубина ' + item.depth;
      return line;
    }));
    const history = new globalThis.RuleHistory(
      stored[addresses.pagePrefix + currentPage],
      stored[addresses.historyPrefix + currentPage]
    );
    canUndo = history.canUndo;
    canRedo = history.canRedo;
    hasSavedRules = Object.keys(stored).some(key => addresses.isRuleKey(key));
    empty.hidden = entries.length > 0;
    updateButtons();
  }

  async function run(operation) {
    busy = true;
    updateButtons();
    status.textContent = '';
    try {
      await operation();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      updateButtons();
    }
  }

  pick.addEventListener('click', () => run(async () => {
    const result = await runtime.sendMessage({ type: 'start-picker', tabId });
    if (!result?.ready) throw Error(result?.error || 'Выбор на этой странице недоступен.');
    window.close();
  }));

  textForm.addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      const result = await runtime.sendMessage({
        type: 'save-text-rule',
        tabId,
        page: currentPage,
        text: textInput.value,
        depth: depthInput.valueAsNumber
      });
      if (!result?.saved) throw Error(result?.error || 'Правило не сохранено.');
      await loadRules();
      status.textContent = 'Правило для текущей страницы сохранено.';
    });
  });

  function moveHistory(type, success, emptyMessage) {
    return run(async () => {
      const result = await runtime.sendMessage({ type, tabId, page: currentPage });
      await loadRules();
      if (!result?.changed) throw Error(result?.error || emptyMessage);
      status.textContent = success;
    });
  }

  undo.addEventListener('click', () => moveHistory('undo-rule', 'Действие отменено.', 'Нет шага назад.'));
  redo.addEventListener('click', () => moveHistory('redo-rule', 'Действие восстановлено.', 'Нет шага вперёд.'));

  reset.addEventListener('click', () => run(async () => {
    const result = await runtime.sendMessage({ type: 'reset-rules' });
    if (!result?.cleared) throw Error(result?.error || 'Ошибка сброса правил.');
    await loadRules();
    status.textContent = 'Все правила сброшены.';
  }));

  storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some(key => addresses.isRuleKey(key))) {
      loadRules().catch(console.error);
    }
  });

  run(async () => {
    const [tab] = await tabs.query({ active: true, currentWindow: true });
    currentPage = addresses.page(tab?.url);
    page.textContent = currentPage || 'На этой странице выбор недоступен.';
    if (currentPage) tabId = tab.id;
    await loadRules();
  });
})();
