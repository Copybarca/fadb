(() => {
  const { storage, tabs } = globalThis.browser ?? globalThis.chrome;
  const form = document.querySelector('form');
  const controls = form.querySelector('fieldset');
  const domain = document.querySelector('#domain');
  const selector = document.querySelector('#selector');
  const depth = document.querySelector('#depth');
  const reset = document.querySelector('#reset');
  const status = document.querySelector('#status');
  const pick = document.querySelector('#pick');
  const picked = document.querySelector('#picked');

  const keyFor = host => 'ad-rule:' + host;

  async function loadRule() {
    const key = keyFor(domain.value);
    const values = await storage.local.get(key);
    const rule = values[key];
    selector.value = rule?.selector ?? '';
    depth.value = rule?.depth ?? '';
    const count = rule?.picked?.length ?? 0;
    picked.textContent = count ? 'Сохранено правил выбора. ' + count : '';
  }

  async function run(operation, errorMessage) {
    controls.disabled = true;
    try {
      await operation();
    } catch (error) {
      status.textContent = errorMessage;
      console.error(error);
    } finally {
      controls.disabled = false;
    }
  }

  pick.addEventListener('click', () => {
    run(async () => {
      const [tab] = await tabs.query({ active: true, currentWindow: true });
      const id = crypto.randomUUID();
      await storage.local.set({ 'mail-picker-active': id });
      const response = await tabs.sendMessage(tab.id, { type: 'mail-picker-start', id });
      if (!response?.ready) throw new Error('Вкладка не ответила.');
      window.close();
    }, 'Откройте или обновите вкладку Почты Mail и попробуйте снова.');
  });

  domain.addEventListener('change', () => {
    status.textContent = '';
    run(async () => {
      selector.value = '';
      depth.value = '';
      await loadRule();
    }, 'Ошибка чтения правила.');
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const css = selector.value.trim();
    const levels = depth.value === '' ? null : depth.valueAsNumber;

    if (!css && levels === null) {
      status.textContent = 'Укажите селектор или глубину.';
      return;
    }

    if (css) {
      try {
        document.querySelector(css);
      } catch {
        status.textContent = 'Проверьте синтаксис селектора CSS.';
        return;
      }
    }

    if (levels !== null && (!Number.isSafeInteger(levels) || levels < 0)) {
      status.textContent = 'Введите целое число от нуля.';
      return;
    }

    const host = domain.value;
    run(async () => {
      const key = keyFor(host);
      const values = await storage.local.get(key);
      await storage.local.set({ [key]: { ...values[key], selector: css, depth: levels } });
      status.textContent = 'Правило сохранено для ' + host + '.';
    }, 'Ошибка сохранения правила.');
  });

  reset.addEventListener('click', () => {
    const host = domain.value;
    run(async () => {
      await storage.local.remove(keyFor(host));
      selector.value = '';
      depth.value = '';
      picked.textContent = '';
      status.textContent = 'Правила сброшены для ' + host + '.';
    }, 'Ошибка сброса правила.');
  });

  run(async () => {
    const values = await storage.local.get('mail-picker-host');
    const host = values['mail-picker-host'];
    if (host === 'e.mail.ru' || host === 'app.mail.ru') domain.value = host;
    await loadRule();
  }, 'Ошибка чтения правила.');
})();
