(() => {
  const { runtime } = globalThis.browser ?? globalThis.chrome;
  const addresses = globalThis.ruleAddress;
  let active;
  let receivedCommand = false;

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

  function makeHint(message) {
    const hint = document.createElement('div');
    hint.className = 'personal-mail-picker-hint';
    hint.setAttribute('role', 'status');
    hint.setAttribute('data-personal-picker-ui', '');
    hint.textContent = message;
    document.documentElement.append(hint);
    return hint;
  }

  function announce(message) {
    const hint = makeHint(message);
    setTimeout(() => hint.remove(), 2600);
  }

  function stopPicker() {
    if (!active) return;
    active.stop();
    active.hint.remove();
    active = undefined;
  }

  async function savePicked({ element, cssSelector }, id) {
    const tags = badgeTags(element);
    const rule = tags ? { tags } : { selector: cssSelector };
    try {
      const result = await runtime.sendMessage({ type: 'save-picked', id, rule });
      if (!result?.saved) throw Error(result?.error || 'Правило не сохранено.');
      announce('Блок скрыт. Правило сохранено для этой страницы.');
    } catch (error) {
      announce(error.message);
      runtime.sendMessage({ type: 'cancel-picker', id }).catch(console.error);
    }
  }

  function askFrame(frame) {
    frame.contentWindow?.postMessage({ type: 'mail-picker-check' }, '*');
  }

  function startPicker(id) {
    if (active?.id === id || !document.body) return;
    stopPicker();
    const hint = makeHint('Клик скрывает блок. Стрелка вверх расширяет рамку. Стрелка вниз сужает. Esc отменяет.');
    const frames = new WeakSet();
    const stop = globalThis.selectorApi.startElementPicker(data => {
      stopPicker();
      savePicked(data, id);
    }, {
      canEnterFrame: element => frames.has(element),
      onCancel() {
        stopPicker();
        runtime.sendMessage({ type: 'cancel-picker', id }).catch(console.error);
      }
    });
    active = { id, hint, stop, frames };
    for (const frame of document.querySelectorAll('iframe, frame')) askFrame(frame);
    if (window.parent !== window) window.parent.postMessage({ type: 'mail-picker-ready', id }, '*');
  }

  window.addEventListener('message', event => {
    if (!active || !addresses.page(event.origin)) return;
    if (event.data?.type === 'mail-picker-check' && event.source === window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'mail-picker-ready', id: active.id }, event.origin);
    }
    if (event.data?.type !== 'mail-picker-ready' || event.data.id !== active.id) return;
    const frame = [...document.querySelectorAll('iframe, frame')]
      .find(element => element.contentWindow === event.source);
    if (frame) active.frames.add(frame);
  });

  window.addEventListener('load', event => {
    if (active && (event.target.localName === 'iframe' || event.target.localName === 'frame')) {
      active.frames.delete(event.target);
      askFrame(event.target);
    }
  }, true);

  runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'picker-start') {
      receivedCommand = true;
      startPicker(message.id);
      sendResponse({ ready: Boolean(active) });
    } else if (message?.type === 'picker-stop') {
      receivedCommand = true;
      if (active?.id === message.id) stopPicker();
    }
  });

  if (window.parent !== window) {
    runtime.sendMessage({ type: 'page-context' }).then(context => {
      if (!receivedCommand && context?.id) startPicker(context.id);
    }).catch(console.error);
  }
})();
