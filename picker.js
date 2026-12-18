(() => {
  const { runtime, storage } = globalThis.browser ?? globalThis.chrome;
  const activeKey = 'mail-picker-active';
  const finishKey = 'mail-picker-finished';
  const recentHostKey = 'mail-picker-host';
  const key = 'ad-rule:' + location.hostname;
  const allowedSites = new Set(runtime.getManifest().content_scripts
    .flatMap(script => script.matches)
    .map(pattern => {
      const url = new URL(pattern);
      return url.protocol + '//' + url.hostname;
    }));
  let active;

  function frameOrigin(element) {
    if (element.localName !== 'iframe' && element.localName !== 'frame') return null;
    const src = element.getAttribute('src') || 'about:blank';
    if (!URL.canParse(src, location.href)) return null;
    const url = new URL(src, location.href);
    return allowedSites.has(url.protocol + '//' + url.hostname) ? url.origin : null;
  }

  function askFrame(frame, id) {
    const origin = frameOrigin(frame);
    if (origin) frame.contentWindow?.postMessage({ type: 'mail-picker-check', id }, origin);
  }

  async function acceptParentRequest(event) {
    const id = event.data.id;
    if (active?.id !== id) {
      const session = await storage.local.get([activeKey, finishKey]);
      if (session[activeKey] !== id || session[finishKey] === id) return;
      startPicker(id);
    }
    window.parent.postMessage({ type: 'mail-picker-ready', id }, event.origin);
  }

  window.addEventListener('message', event => {
    if (!/^https?:\/\//.test(event.origin)) return;
    const source = new URL(event.origin);
    if (!allowedSites.has(source.protocol + '//' + source.hostname)) return;

    const type = event.data?.type;
    if (type === 'mail-picker-check' && typeof event.data.id === 'string' &&
        window.parent !== window && event.source === window.parent) {
      acceptParentRequest(event).catch(console.error);
      return;
    }
    if (!active || (type !== 'mail-picker-available' && type !== 'mail-picker-ready')) return;
    const frame = [...document.querySelectorAll('iframe, frame')]
      .find(element => element.contentWindow === event.source);
    if (!frame) return;

    if (type === 'mail-picker-available') {
      event.source.postMessage({ type: 'mail-picker-check', id: active.id }, event.origin);
    }
    if (type === 'mail-picker-ready' && event.data.id === active.id) active.frames.add(frame);
  });

  window.addEventListener('load', event => {
    if (active && (event.target.localName === 'iframe' || event.target.localName === 'frame')) {
      active.frames.delete(event.target);
      askFrame(event.target, active.id);
    }
  }, true);

  function badgeTags(target) {
    const labels = [target, ...target.querySelectorAll('*')].filter(
      node => !node.children.length && /^Реклама$/iu.test(node.textContent.trim())
    );
    if (labels.length !== 1) return null;

    const tags = [];
    let node = labels[0];
    while (node !== target) {
      tags.push(node.localName);
      node = node.parentElement;
    }
    tags.push(target.localName);
    return tags;
  }

  async function savePicked({ element, cssSelector }, id) {
    const path = location.pathname;
    const tags = badgeTags(element);
    const item = tags ? { path, tags } : { path, selector: cssSelector };
    const values = await storage.local.get(key);
    const rule = values[key] ?? {};
    const picked = rule.picked ?? [];
    const repeated = picked.some(previous => JSON.stringify(previous) === JSON.stringify(item));
    await storage.local.set({
      [key]: { ...rule, picked: repeated ? picked : [...picked, item] },
      [recentHostKey]: location.hostname,
      [finishKey]: id
    });
  }

  function makeHint(message) {
    const hint = document.createElement('div');
    hint.className = 'personal-mail-picker-hint';
    hint.setAttribute('role', 'status');
    hint.textContent = message;
    document.body.append(hint);
    return hint;
  }

  function stopPicker() {
    if (!active) return;
    active.stop();
    active.hint.remove();
    active = undefined;
  }

  function startPicker(id) {
    stopPicker();
    const hint = makeHint('Клик скрывает блок. Стрелка вверх расширяет рамку. Стрелка вниз сужает. Esc отменяет.');
    const frames = new WeakSet();
    const stop = globalThis.selectorApi.startElementPicker(data => {
      stopPicker();
      if (frameOrigin(data.element)) {
        const warning = makeHint('Встроенная почта не ответила. Обновите вкладку и повторите выбор.');
        setTimeout(() => warning.remove(), 3000);
        storage.local.set({ [finishKey]: id }).catch(console.error);
        return;
      }

      savePicked(data, id).then(() => {
        const confirmation = makeHint('Блок скрыт. Правило сохранено для этой страницы.');
        setTimeout(() => confirmation.remove(), 2200);
      }).catch(error => {
        console.error('Ошибка сохранения выбранного блока.', error);
        const warning = makeHint('Правило не сохранено. Выберите блок ещё раз.');
        setTimeout(() => warning.remove(), 3000);
      });
    }, {
      canEnterFrame: element => frames.has(element),
      onCancel() {
        stopPicker();
        storage.local.set({ [finishKey]: id }).catch(console.error);
      }
    });
    active = { id, hint, stop, frames };
    for (const frame of document.querySelectorAll('iframe, frame')) askFrame(frame, id);
    if (window.parent !== window) window.parent.postMessage({ type: 'mail-picker-ready', id }, '*');
  }

  runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'mail-picker-start' || !document.body) return;
    startPicker(message.id);
    sendResponse({ ready: true });
  });

  storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !active) return;
    if (changes[finishKey]?.newValue === active.id ||
        (Object.hasOwn(changes, activeKey) && changes[activeKey].newValue !== active.id)) stopPicker();
  });

  if (window.parent !== window) window.parent.postMessage({ type: 'mail-picker-available' }, '*');
})();
