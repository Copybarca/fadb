(() => {
  function getUniqueSelector(element) {
    const candidates = [];
    if (element.id) candidates.push('#' + CSS.escape(element.id));
    for (const name of ['data-testid', 'data-test-id', 'data-qa']) {
      const value = element.getAttribute(name);
      if (value) candidates.push('[' + name + '=' + CSS.escape(value) + ']');
    }
    for (const selector of candidates) {
      if (document.querySelectorAll(selector).length === 1 && element.matches(selector)) {
        return selector;
      }
    }

    const path = [];
    for (let node = element; node !== document.body; node = node.parentElement) {
      const siblings = [...node.parentElement.children].filter(
        sibling => sibling.localName === node.localName
      );
      const index = siblings.indexOf(node) + 1;
      path.unshift(CSS.escape(node.localName) + ':nth-of-type(' + index + ')');
    }
    return 'body > ' + path.join(' > ');
  }

  function describeElement(element) {
    const { left, top, width, height } = element.getBoundingClientRect();
    return {
      element,
      tagName: element.localName,
      id: element.id || null,
      classes: [...element.classList],
      text: (element.innerText ?? element.textContent ?? '').trim().slice(0, 100),
      attributes: Object.fromEntries(
        [...element.attributes].map(attribute => [attribute.name, attribute.value])
      ),
      rect: {
        x: Math.round(left + window.scrollX),
        y: Math.round(top + window.scrollY),
        width: Math.round(width),
        height: Math.round(height)
      },
      cssSelector: getUniqueSelector(element)
    };
  }

  function startElementPicker(onSelect, { onCancel, canEnterFrame = () => false } = {}) {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const shield = document.createElement('div');
    shield.setAttribute('aria-hidden', 'true');
    shield.setAttribute('data-personal-picker-ui', '');
    Object.assign(shield.style, {
      position: 'fixed',
      inset: '0',
      background: 'transparent',
      cursor: 'crosshair',
      zIndex: '2147483647'
    });
    shield.style.setProperty('pointer-events', 'auto', 'important');

    const outline = document.createElement('div');
    outline.className = 'personal-mail-picker-outline';
    outline.setAttribute('aria-hidden', 'true');
    outline.setAttribute('data-personal-picker-ui', '');
    Object.assign(outline.style, {
      position: 'fixed',
      pointerEvents: 'none',
      boxSizing: 'border-box',
      border: '2px solid #3478f6',
      background: '#3478f620',
      zIndex: '2147483647',
      display: 'none'
    });
    // Слой выбора находится вне содержимого страницы, к которому применяются правила скрытия.
    document.documentElement.append(shield, outline);

    let hovered;
    let target;
    let level = 0;

    function stop() {
      controller.abort();
      shield.remove();
      outline.remove();
    }

    function drawOutline() {
      if (!target?.isConnected) {
        outline.style.display = 'none';
        return;
      }
      const { left, top, width, height } = target.getBoundingClientRect();
      Object.assign(outline.style, {
        display: 'block',
        left: left + 'px',
        top: top + 'px',
        width: width + 'px',
        height: height + 'px'
      });
    }

    function hitTest(event) {
      const element = document.elementsFromPoint(event.clientX, event.clientY)
        .find(node => node !== shield && node !== outline);
      const enterFrame = Boolean(element && canEnterFrame(element));
      shield.style.setProperty('pointer-events', enterFrame ? 'none' : 'auto', 'important');

      const candidate = !enterFrame && element !== document.body && element && document.body.contains(element)
        ? element
        : null;
      if (candidate !== hovered) {
        hovered = target = candidate;
        level = 0;
      }
      drawOutline();
    }

    function consume(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    window.addEventListener('pointermove', hitTest, options);
    window.addEventListener('pointerdown', event => {
      hitTest(event);
      consume(event);
    }, options);
    window.addEventListener('auxclick', consume, options);
    window.addEventListener('scroll', drawOutline, options);
    window.addEventListener('resize', drawOutline, options);

    window.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        consume(event);
        stop();
        onCancel?.();
        return;
      }
      if (!target || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
      consume(event);
      if (event.key === 'ArrowUp' && target.parentElement !== document.body) level++;
      if (event.key === 'ArrowDown' && level > 0) level--;
      target = hovered;
      for (let index = 0; index < level; index++) target = target.parentElement;
      drawOutline();
    }, options);

    window.addEventListener('click', event => {
      hitTest(event);
      consume(event);
      if (!target?.isConnected) return;
      const selection = target;
      stop();
      onSelect(describeElement(selection));
    }, options);

    return stop;
  }

  globalThis.selectorApi = { startElementPicker };
})();
