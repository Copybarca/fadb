(() => {
  const { runtime, storage } = globalThis.browser ?? globalThis.chrome;
  const addresses = globalThis.ruleAddress;
  const legacyKey = addresses.legacyPrefix + location.hostname;
  const listener = new globalThis.ReprintListener(document);
  const top = window === window.top;
  let page = top ? addresses.page(location.href) : null;
  let revision = 0;

  async function refresh(nextPage = page) {
    page = nextPage;
    const currentRevision = ++revision;
    const pageKey = page ? addresses.pagePrefix + page : null;
    const keys = pageKey ? [legacyKey, pageKey] : [legacyKey];
    const values = await storage.local.get(keys);
    if (currentRevision !== revision) return;

    const legacy = values[legacyKey];
    const frame = addresses.page(location.href);
    const picked = (values[pageKey] ?? [])
      // Текстовое правило относится ко всей открытой странице, включая её фреймы.
      .filter(item => typeof item.text === 'string' || (item.frame === frame && item.top === top))
      .map(item => ({ ...item, path: location.pathname }));

    listener.setRule(picked.length
      ? { ...legacy, picked: [...(legacy?.picked ?? []), ...picked] }
      : legacy);
  }

  function update(nextPage = page) {
    refresh(nextPage).catch(error => console.error('Ошибка чтения правил скрытия.', error));
  }

  storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (Object.hasOwn(changes, legacyKey) || (page && Object.hasOwn(changes, addresses.pagePrefix + page))) {
      update();
    }
  });

  runtime.onMessage.addListener(message => {
    if (message?.type === 'page-changed') update(message.page);
  });

  const moved = () => update(top ? addresses.page(location.href) : page);
  window.addEventListener('popstate', moved);
  window.navigation?.addEventListener('currententrychange', moved);

  if (top) update();
  else {
    const initialRevision = revision;
    runtime.sendMessage({ type: 'page-context' }).then(context => {
      if (revision === initialRevision) update(context?.page ?? null);
    }).catch(console.error);
  }
})();
