(function mountPet(restoredPosition, focusReveal = false) {
  const key = '__QINGXIAO_PET_DISPOSE__';
  const reactionKey = '__QINGXIAO_PET_REACTION__';
  const reactionEvent = 'qingxiao-pet:reaction';
  const settingsTargetKey = 'qingxiao-pet:settings-target';
  const desktopShell = location.protocol === 'qx-pet:' ? window.qingxiaoDesktop : undefined;
  const trial = location.protocol==='qx-pet:' && location.pathname==='/trial-stage'
    || location.pathname==='/qx-pet/trial-stage';
  const guest=trial&&new URL(location.href).searchParams.get('guest')==='1';
  if (globalThis[key]) return;

  const base = '/qx-pet';
  function rememberSettingsTarget(target) {
    const value = target || 'appearance';
    try { localStorage.setItem(settingsTargetKey, value); } catch {}
    setTimeout(() => {
      try {
        if (localStorage.getItem(settingsTargetKey) === value) localStorage.removeItem(settingsTargetKey);
      } catch {}
    }, 4000);
  }
  const forms = {
    base: ['v2/base/qingxiao-base-production-v01-610', '基础形态'],
    'heart-demon': ['v2/heart-demon/qingxiao-heart-demon-production-v01-610', '心魔'],
    ephemeral: ['v2/ephemeral/qingxiao-ephemeral-production-v01-610', '昙体仙身'],
  };
  const menuSections = [
    { title: '外观', hint: '显示位置、形态、大小与锁定', appearance: true },
    { title: '待机', hint: '跟随、睡眠、帧率与安静时段', standby: true },
    { title: '互动', hint: '点击回应、会话反馈与动作预览', interaction: true },
    { title: '桌面', hint: '窗口行为、视觉风格与完整设置', desktop: true },
  ];
  const clickMotions = {
    base: { duration: 650, petDuration: 1670, headTurn: -8, headBlink: 1, bodyTurn: 8, bodyGaze: -0.7 },
    'heart-demon': { duration: 560, petDuration: 1470, headTurn: -9, headBlink: 1, bodyTurn: -8, bodyGaze: 0.72, ribbon: -0.42 },
    ephemeral: { duration: 900, petDuration: 1870, headTurn: 8, headBlink: 1, bodyTurn: 7, bodyGaze: 0.30, ribbon: 1 },
  };
  const reactionLines = { thinking: '容我想想。', complete: '办妥了。' };
  const previewParameters = {
    Blink: ['ParamEyeLOpen', 'ParamEyeROpen'],
    Nod: ['ParamAngleY', 'ParamBodyAngleY', 'ParamEyeLOpen', 'ParamEyeROpen'],
    Shake: ['ParamAngleX', 'ParamBodyAngleX', 'ParamAngleZ'],
    Talk: ['ParamMouthOpenY', 'ParamMouthForm', 'ParamAngleY', 'ParamBrowLY', 'ParamBrowRY'],
    Greeting: [
      'ParamAngleX', 'ParamAngleY', 'ParamAngleZ', 'ParamBodyAngleY',
      'ParamEyeLSmile', 'ParamEyeRSmile', 'ParamMouthForm', 'ParamBrowLY', 'ParamBrowRY',
    ],
    Thinking: [
      'ParamAngleX', 'ParamAngleY', 'ParamAngleZ', 'ParamEyeBallX', 'ParamEyeBallY',
      'ParamEyeLOpen', 'ParamEyeROpen', 'ParamBrowLY', 'ParamBrowRY', 'ParamMouthForm',
    ],
    Complete: [
      'ParamAngleX', 'ParamAngleY', 'ParamAngleZ', 'ParamBodyAngleY',
      'ParamEyeLSmile', 'ParamEyeRSmile', 'ParamMouthForm', 'ParamBrowLY', 'ParamBrowRY',
    ],
  };
  let previewDurations;
  const feedbackOptions = [
    { key: 'thinkingFeedback', state: 'thinking', label: '思考反馈' },
    { key: 'completionFeedback', state: 'complete', label: '完成反馈' },
  ];
  const nodes = new Set();
  const pending = new AbortController();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let app;
  let settings;
  let events;
  let observer;
  let active = true;
  let reconnectCheck;
  let syncReaction;
  let applyExternalSettings;
  let refreshQuietPanel;
  let quietTimer;
  let quietActive = false;
  let syncDesktopCursor;
  let disposeInteraction;
  let interaction;
  let performer;
  let presence;
  let tapMotion,studioTools,touchSound,studioPacks,activePack;
  let studioCadence=0,packCursor=0;
  let motionPackValue;
  let buildTouchControl;
  let companionClock,deskStatus={companion:0,pass:false},showCompanion,refreshCompanionButton;
  let schedule;
  let onBattery=false;
  let desktopStateTimer, desktopStateClock;
  let bypassQuietUntil=0;
  let scheduledQuiet=false;
  let secondaryMotion;
  let dragging = false;
  let gazeBurst = false;
  // Desktop views can receive their first visibility event before the new
  // renderer has subscribed after a reload. Start visible so gaze tracking is
  // never left disabled while the native window is actually on screen.
  let shellVisible = true, trialVisible=true;
  const selectUi = createSelectUi();
  pending.signal.addEventListener('abort', () => selectUi.close(false), { once: true });

  function createSelectUi() {
    const supportsBase = (() => {
      try {
        return CSS.supports('appearance: base-select') && CSS.supports('selector(::picker(select))');
      } catch {
        return false;
      }
    })();
    const forcedFallback = globalThis.__QX_PET_FORCE_SELECT_FALLBACK__ === true;
    const fallback = forcedFallback || !supportsBase;
    const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    const indexDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
    const records = new WeakMap();
    let popup;
    let openState;
    let uid = 0;
    let typeBuffer = '';
    let typeTimer;
    let disposeOpenListeners;
    const pointerActivation = new WeakMap();

    function optionLabel(option) {
      return String(option?.label || option?.textContent || '').replace(/\s+/g, ' ').trim() || '未选择';
    }

    function accessibleLabel(select) {
      const explicit = select.getAttribute('aria-label')?.trim();
      if (explicit) return explicit;
      for (const label of select.labels ? [...select.labels] : []) {
        const copy = label.cloneNode(true);
        for (const hidden of copy.querySelectorAll('select, option, .qx-pet-select-display, [aria-hidden="true"]')) {
          hidden.remove();
        }
        const text = copy.textContent.replace(/\s+/g, ' ').trim();
        if (text) return text;
      }
      return select.title?.trim() || '选项';
    }

    function ensurePopup() {
      if (popup?.isConnected) return popup;
      popup = document.createElement('div');
      popup.className = 'qx-pet-select-popup';
      popup.id = `qx-pet-select-popup-${++uid}`;
      popup.setAttribute('role', 'listbox');
      popup.hidden = true;
      popup.addEventListener('pointerdown', event => event.preventDefault());
      popup.addEventListener('click', event => {
        const item = event.target.closest?.('.qx-pet-select-option');
        if (!item || item.getAttribute('aria-disabled') === 'true') return;
        choose(Number(item.dataset.index));
      });
      return popup;
    }

    function selectedIndex(select) {
      const index = select.selectedIndex;
      return index >= 0 ? index : select.options[0] ? 0 : -1;
    }

    function sync(select) {
      const record = records.get(select);
      if (!record) return;
      const index = selectedIndex(select);
      const text = index >= 0 ? optionLabel(select.options[index]) : '未选择';
      record.value.textContent = text;
      record.value.title = text;
      record.wrapper.dataset.disabled = String(select.disabled);
      record.wrapper.dataset.open = String(openState?.select === select);
      record.wrapper.dataset.empty = String(!select.options.length);
      select.setAttribute('aria-expanded', String(openState?.select === select));
      if (select.disabled && openState?.select === select) close(false);
      if (openState?.select === select) rebuild();
    }

    function queueSync(select) {
      queueMicrotask(() => sync(select));
    }

    function detachOpenListeners() {
      disposeOpenListeners?.();
      disposeOpenListeners = undefined;
    }

    function close(restoreFocus = true) {
      if (!openState) return;
      const { select, wrapper } = openState;
      openState = undefined;
      detachOpenListeners();
      wrapper?.removeAttribute('data-open');
      select?.setAttribute('aria-expanded', 'false');
      select?.removeAttribute('aria-activedescendant');
      if (popup) {
        popup.hidden = true;
        popup.replaceChildren();
      }
      typeBuffer = '';
      clearTimeout(typeTimer);
      if (restoreFocus && select?.isConnected && !select.disabled) select.focus({ preventScroll: true });
    }

    function positionPopup() {
      if (!openState) return;
      const { wrapper, record } = openState;
      const trigger = wrapper.getBoundingClientRect();
      if (!record.select.isConnected || !trigger.width || !trigger.height) {
        close(false);
        return;
      }
      let containingBlock;
      for (let node = record.host; node && node !== document.documentElement; node = node.parentElement) {
        const style = getComputedStyle(node);
        const willChange = style.willChange || '';
        if ([
          style.transform, style.filter, style.perspective, style.backdropFilter,
          style.webkitBackdropFilter, style.translate, style.rotate, style.scale,
        ].some(value => value && value !== 'none')
          || /(?:layout|paint|strict|content)/.test(style.contain || '')
          || /(?:transform|filter|perspective|backdrop-filter)/.test(willChange)) {
          containingBlock = node;
          break;
        }
      }
      const origin = containingBlock ? containingBlock.getBoundingClientRect() : { left: 0, top: 0 };
      const vw = innerWidth;
      const vh = innerHeight;
      const margin = 8;
      const gap = 6;
      const width = Math.min(vw - margin * 2, Math.max(trigger.width, 196));
      let left = Math.max(margin, Math.min(vw - margin - width, trigger.right - width));
      popup.style.width = `${width}px`;
      popup.style.left = `${left - origin.left}px`;
      popup.style.maxHeight = 'none';
      popup.style.visibility = 'hidden';
      popup.hidden = false;
      const natural = popup.scrollHeight;
      const below = vh - trigger.bottom - margin - gap;
      const above = trigger.top - margin - gap;
      const openUp = below < Math.min(natural, 190) && above > below;
      const room = Math.max(0, openUp ? above : below);
      const maxHeight = Math.max(24, Math.min(320, room));
      popup.style.maxHeight = `${maxHeight}px`;
      const height = Math.min(popup.scrollHeight, maxHeight);
      let top = openUp ? trigger.top - gap - height : trigger.bottom + gap;
      top = Math.max(margin, Math.min(vh - margin - height, top));
      popup.style.top = `${top - origin.top}px`;
      popup.dataset.placement = openUp ? 'top' : 'bottom';
      popup.style.visibility = '';
    }

    function items() {
      return openState ? [...popup.querySelectorAll('.qx-pet-select-option')] : [];
    }

    function setActive(index) {
      if (!openState) return;
      const list = items();
      if (!list.length) {
        openState.activeIndex = -1;
        openState.select.removeAttribute('aria-activedescendant');
        return;
      }
      let next = index;
      if (next < 0) next = list.length - 1;
      if (next >= list.length) next = 0;
      for (let attempts = 0; attempts < list.length
        && list[next]?.getAttribute('aria-disabled') === 'true'; attempts++) {
        next = (next + 1) % list.length;
      }
      if (list[next]?.getAttribute('aria-disabled') === 'true') {
        openState.activeIndex = -1;
        openState.select.removeAttribute('aria-activedescendant');
        return;
      }
      openState.activeIndex = next;
      list.forEach((item, at) => {
        item.classList.toggle('is-active', at === next);
        item.setAttribute('aria-selected', String(at === openState.selectedIndex));
      });
      openState.select.setAttribute('aria-activedescendant', list[next].id);
      list[next].scrollIntoView({ block: 'nearest' });
    }

    function rebuild() {
      if (!openState) return;
      const { select, record } = openState;
      ensurePopup();
      if (popup.parentElement !== record.host) record.host.append(popup);
      popup.replaceChildren();
      select.setAttribute('aria-controls', popup.id);
      popup.setAttribute('aria-label', accessibleLabel(select));
      const options = [...select.options];
      if (!options.length) {
        const empty = document.createElement('div');
        empty.className = 'qx-pet-select-empty';
        empty.setAttribute('role', 'status');
        empty.textContent = '暂无可选项';
        popup.append(empty);
        openState.activeIndex = -1;
        select.removeAttribute('aria-activedescendant');
        positionPopup();
        return;
      }
      openState.selectedIndex = select.selectedIndex;
      options.forEach((option, index) => {
        const item = document.createElement('div');
        item.className = 'qx-pet-select-option';
        item.id = `${popup.id}-option-${index}`;
        item.dataset.index = String(index);
        item.dataset.value = option.value;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(index === select.selectedIndex));
        item.setAttribute('aria-disabled', String(option.disabled));
        const label = document.createElement('span');
        label.className = 'qx-pet-select-option-label';
        label.textContent = optionLabel(option);
        item.append(label);
        if (index === select.selectedIndex) {
          const mark = document.createElement('span');
          mark.className = 'qx-pet-select-option-mark';
          mark.setAttribute('aria-hidden', 'true');
          item.append(mark);
        }
        popup.append(item);
      });
      let initial = select.selectedIndex;
      if (initial < 0 || options[initial]?.disabled) initial = options.findIndex(option => !option.disabled);
      positionPopup();
      setActive(initial);
    }

    function addOpenListeners() {
      detachOpenListeners();
      const controller = new AbortController();
      disposeOpenListeners = () => controller.abort();
      const { signal } = controller;
      document.addEventListener('pointerdown', event => {
        const state = openState;
        if (!state) return;
        if (state.select === event.target || state.wrapper.contains(event.target)
          || popup?.contains(event.target)) return;
        close(false);
      }, { capture: true, signal });
      document.addEventListener('focusin', event => {
        const state = openState;
        if (!state) return;
        if (event.target === state.select || state.wrapper.contains(event.target)
          || popup?.contains(event.target)) return;
        close(false);
      }, { capture: true, signal });
      document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && openState) {
          event.preventDefault();
          event.stopPropagation();
          close(true);
        }
      }, { capture: true, signal });
      window.addEventListener('resize', positionPopup, { signal });
      document.addEventListener('scroll', event => {
        if (!popup?.contains(event.target)) positionPopup();
      }, { capture: true, signal });
    }

    function open(select) {
      if (!select || select.disabled || select.multiple || !select.isConnected) return;
      if (openState?.select === select) return;
      if (openState) close(false);
      const record = records.get(select);
      if (!record) return;
      const rect = record.wrapper.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      ensurePopup();
      openState = { select, wrapper: record.wrapper, record, activeIndex: -1, selectedIndex: select.selectedIndex };
      record.wrapper.dataset.open = 'true';
      select.setAttribute('aria-expanded', 'true');
      addOpenListeners();
      rebuild();
    }

    function choose(index) {
      if (!openState) return;
      const option = openState.select.options[index];
      if (!option || option.disabled) return;
      const select = openState.select;
      const changed = select.selectedIndex !== index;
      close(false);
      if (changed) {
        select.value = option.value;
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      select.focus({ preventScroll: true });
      sync(select);
    }

    function handleOpenKey(event) {
      if (!openState || event.isComposing || event.altKey && !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      const list = items();
      const enabled = list.map((item, index) => item.getAttribute('aria-disabled') === 'true' ? -1 : index)
        .filter(index => index >= 0);
      if (!enabled.length) {
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopPropagation(); close(true);
        }
        return;
      }
      const current = openState.activeIndex;
      const position = Math.max(0, enabled.indexOf(current));
      const handled = key => { event.preventDefault(); event.stopPropagation(); setActive(key); };
      if (event.key === 'ArrowDown') return handled(enabled[(position + 1) % enabled.length]);
      if (event.key === 'ArrowUp') return handled(enabled[(position - 1 + enabled.length) % enabled.length]);
      if (event.key === 'Home') return handled(enabled[0]);
      if (event.key === 'End') return handled(enabled[enabled.length - 1]);
      if (event.key === 'PageDown') return handled(enabled[Math.min(enabled.length - 1, position + 5)]);
      if (event.key === 'PageUp') return handled(enabled[Math.max(0, position - 5)]);
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); event.stopPropagation();
        if (openState.activeIndex >= 0) choose(openState.activeIndex);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); close(true); return;
      }
      if (event.key === 'Tab') {
        close(false);
        return;
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
        clearTimeout(typeTimer);
        typeBuffer += event.key.toLocaleLowerCase();
        typeTimer = setTimeout(() => { typeBuffer = ''; }, 650);
        const start = current < 0 ? 0 : current + 1;
        for (let offset = 0; offset < list.length; offset++) {
          const index = (start + offset) % list.length;
          if (list[index].getAttribute('aria-disabled') === 'true') continue;
          if (list[index].textContent.trim().toLocaleLowerCase().startsWith(typeBuffer)) {
            event.preventDefault(); event.stopPropagation(); setActive(index); break;
          }
        }
      }
    }

    function handleClosedKey(event) {
      if (!openState && ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
        if (event.altKey && event.key === 'ArrowUp') return;
        event.preventDefault();
        event.stopPropagation();
        open(event.currentTarget);
      } else if (event.key === 'Escape' && openState) {
        handleOpenKey(event);
      }
    }

    function selectKeydown(event) {
      if (openState?.select === event.currentTarget) handleOpenKey(event);
      else handleClosedKey(event);
    }

    function patchAccessor(select, name, descriptor) {
      if (!descriptor?.configurable || !descriptor.get || !descriptor.set) return;
      try {
        Object.defineProperty(select, name, {
          configurable: true,
          enumerable: descriptor.enumerable,
          get() { return descriptor.get.call(this); },
          set(value) {
            descriptor.set.call(this, value);
            sync(this);
          },
        });
      } catch {}
    }

    function enhanceFallback(select, host) {
      for (const legacy of [...select.children]) if (legacy.tagName === 'BUTTON') legacy.remove();
      const wrapper = document.createElement('span');
      wrapper.className = 'qx-pet-select';
      wrapper.dataset.qxSelectFallback = 'true';
      const display = document.createElement('span');
      display.className = 'qx-pet-select-display';
      display.setAttribute('aria-hidden', 'true');
      const value = document.createElement('span');
      value.className = 'qx-pet-select-value';
      const chevron = document.createElement('span');
      chevron.className = 'qx-pet-select-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      display.append(value, chevron);
      select.parentNode.insertBefore(wrapper, select);
      wrapper.append(select, display);
      select.classList.add('qx-pet-select-native');
      select.setAttribute('aria-haspopup', 'listbox');
      select.setAttribute('aria-expanded', 'false');
      const record = {
        select, wrapper, display, value,
        host: host || select.closest('[data-qx-pet-owner]') || select.closest('.qx-form-picker') || document.body,
      };
      records.set(select, record);
      patchAccessor(select, 'value', valueDescriptor);
      patchAccessor(select, 'selectedIndex', indexDescriptor);
      const update = () => queueSync(select);
      select.addEventListener('change', update);
      select.addEventListener('input', update);
      select.addEventListener('focus', update);
      select.addEventListener('pointerenter', update);
      select.addEventListener('pointerdown', event => {
        event.preventDefault();
        event.stopPropagation();
        select.focus({ preventScroll: true });
        pointerActivation.set(select, performance.now());
        if (openState?.select === select) close(true);
        else open(select);
      });
      select.addEventListener('mousedown', event => event.preventDefault());
      select.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        if (performance.now() - (pointerActivation.get(select) || 0) < 700) return;
        if (openState?.select === select) close(true);
        else open(select);
      });
      select.addEventListener('keydown', selectKeydown);
      select.addEventListener('blur', () => {
        setTimeout(() => {
          if (openState?.select === select && document.activeElement !== select) close(false);
        }, 0);
      });
      const mutations = new MutationObserver(update);
      mutations.observe(select, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ['disabled', 'label', 'selected'],
      });
      pending.signal.addEventListener('abort', () => mutations.disconnect(), { once: true });
      sync(select);
    }

    function enhanceBase(select) {
      let button = select.querySelector(':scope > button');
      if (!button || !button.querySelector(':scope > selectedcontent')) {
        button?.remove();
        button = document.createElement('button');
        button.type = 'button';
        const content = document.createElement('selectedcontent');
        button.append(content);
        select.prepend(button);
      }
      select.dataset.qxSelectMode = 'base';
    }

    function prepare(select, host) {
      if (!(select instanceof HTMLSelectElement) || select.multiple || records.has(select)) return select;
      if (fallback) {
        enhanceFallback(select, host);
      } else {
        records.set(select, { select, mode: 'base' });
        enhanceBase(select);
      }
      return select;
    }

    return { prepare, close, get fallback() { return fallback; } };
  }

  function dispose() {
    if (!active) return;
    active = false;
    pending.abort();
    events?.close();
    observer?.disconnect();
    clearTimeout(reconnectCheck);
    clearTimeout(quietTimer);
    clearTimeout(desktopStateTimer);
    clearInterval(desktopStateClock);
    companionClock?.close();
    touchSound?.close();
    if (syncReaction) window.removeEventListener(reactionEvent, syncReaction);
    disposeInteraction?.();
    secondaryMotion?.dispose();
    document.removeEventListener('visibilitychange', syncPlayback);
    reducedMotion.removeEventListener('change', syncPlayback);
    try { app?.destroy(true, { children: true, texture: true, baseTexture: true }); }
    finally {
      for (const node of nodes) node.remove();
      nodes.clear();
      if (globalThis.__QINGXIAO_PET_HIT_TEST__) delete globalThis.__QINGXIAO_PET_HIT_TEST__;
      if (globalThis.__QINGXIAO_PET_RUNTIME__) delete globalThis.__QINGXIAO_PET_RUNTIME__;
      if (globalThis[key] === dispose) delete globalThis[key];
    }
  }
  globalThis[key] = dispose;

  const focusQuiet = () => settings.quietOnFocus && document.body.dataset.qxFocus === 'on';
  const isQuiet = () => settings.quietUntil > Date.now() || focusQuiet() || scheduledQuiet || deskStatus.companion>0 || guest;

  function refreshQuiet() {
    clearTimeout(quietTimer);
    const now=Date.now();
    const recurrence=schedule?.quietWindow(settings.quietSchedule,new Date(now),bypassQuietUntil);
    scheduledQuiet=!!recurrence?.active;
    const remaining=Math.min(...[settings.quietUntil,recurrence?.next].filter(n=>n>now).map(n=>n-now));
    // Don't rebuild Date objects per frame. With a configured schedule,
    // recheck at most a minute after a wall-clock or time zone change.
    const hasSchedule=settings.quietSchedule?.mode&&settings.quietSchedule.mode!=='off';
    if (remaining < Infinity || hasSchedule)
      quietTimer = setTimeout(refreshQuiet,Math.min(remaining+20,hasSchedule?60000:2147483647));
    const next = isQuiet();
    const owner = app?.view?.closest('[data-qx-pet-owner]');
    const quietState = String(next);
    if(owner && owner.dataset.quiet!==quietState)owner.dataset.quiet=quietState;
    if (next !== quietActive) {
      quietActive = next;
      if(next)touchSound?.stop();
      // The host can still be holding the last completion during expiry or a manual resume.
      syncReaction?.(false);
    }
    refreshQuietPanel?.();
  }

  function consumeMotionPack(value) {
    motionPackValue = value;
    if (!studioPacks) return;
    activePack = undefined;
    if (value) {
      try { activePack = studioPacks.readMotionPack(value); } catch {}
    }
    studioCadence = 0;
    packCursor = 0;
  }

  function playbackBlocked() {
    const { qxFocus, qxPaused } = document.body.dataset;
    const dshDesktopMode = settings?.displayMode === 'desktop' && !trial && !globalThis.__QINGXIAO_DESKTOP_WINDOW__;
    return dshDesktopMode || !shellVisible || !trialVisible || document.hidden || qxFocus === 'on' || qxPaused === 'true';
  }

  function syncPlayback() {
    if (!app || !active) return;
    const { qxPerf } = document.body.dataset;
    const owner = app.view.closest('[data-qx-pet-owner]');
    const shellAwake = (desktopShell||trial) && owner?.dataset.sleeping !== 'true';
    const economy=qxPerf==='low'||settings.animationMode==='low'||settings.animationMode==='auto'&&onBattery;
    const activeTouch=owner?.dataset.sleeping!=='true' &&
      (tapMotion?.isTouchMotion(owner?.dataset.action)||owner?.dataset.action==='studio');
    const cadence=activeTouch&&!reducedMotion.matches ? 60 : economy ? 15
      : (shellAwake || dragging || gazeBurst) ? 60 : 30;
    if(app.ticker.maxFPS!==cadence)app.ticker.maxFPS=cadence;
    if(owner && owner.dataset.cadence!==String(cadence))owner.dataset.cadence=String(cadence);
    const blocked=playbackBlocked() || Boolean(desktopShell && dragging);
    const paused=blocked || reducedMotion.matches;
    if(!blocked)showCompanion?.(deskStatus);
    syncDesktopCursor?.(!paused && (desktopShell ? settings.gazeMode !== 'off' : settings.gazeMode === 'screen'));
    if (paused) {
      touchSound?.stop();
      // No queued poses while paused. The non-moving reduced-motion
      // acknowledgement is CSS/compositor only; it never starts the rig.
      interaction?.cancelTap?.(blocked);
      performer?.handoff();
      app.stop();
      return;
    }
    app.start();
  }

  function loadScript(file) {
    return new Promise((resolve, reject) => {
      if (!active) return reject(pending.signal.reason);
      const script = document.createElement('script');
      script.src = `${base}/assets/vendor/${file}`;
      nodes.add(script);
      script.onload = resolve;
      script.onerror = () => reject(new Error(`无法加载 ${file}`));
      pending.signal.addEventListener('abort', () => reject(pending.signal.reason), { once: true });
      document.head.append(script);
    });
  }

  function reportDesktopBounds() {
    scheduleDesktopStateReport();
    if (!desktopShell) return;
    const { gl } = app.renderer;
    const canvas = app.view.getBoundingClientRect();
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const alpha = new Uint8Array(width * height);
    let left = width, bottom = height, right = -1, top = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const opacity = pixels[(y * width + x) * 4 + 3];
        alpha[(height - 1 - y) * width + x] = opacity;
        if (opacity < 32) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        bottom = Math.min(bottom, y);
        top = Math.max(top, y);
      }
    }
    desktopShell.ready(right < left ? canvas.toJSON() : {
      mask: { alpha, width, height, box: canvas.toJSON() },
      left: canvas.left + left / width * canvas.width,
      right: canvas.left + (right + 1) / width * canvas.width,
      top: canvas.top + (height - top - 1) / height * canvas.height,
      bottom: canvas.top + (height - bottom) / height * canvas.height,
    }, { form: settings.form, height: settings.height,reduced:reducedMotion.matches });
  }

  function reportDesktopWindowState() {
    if (!globalThis.__QINGXIAO_DESKTOP_WINDOW__ || !active) return;
    const owner = document.querySelector('[data-qx-pet-owner="qingxiao-pet"]');
    if (!owner || owner.dataset.renderState !== 'ready') return;
    const box = owner.getBoundingClientRect();
    const zones = (() => {
      try { return globalThis.__QINGXIAO_PET_RUNTIME__?.zones?.() || []; }
      catch { return []; }
    })();
    void fetch(`${base}/desktop-state`, {
      method: 'POST',
      signal: pending.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        x: box.x, y: box.y, width: box.width, height: box.height,
        dpr: devicePixelRatio || 1,
        viewport: { width: innerWidth, height: innerHeight },
        zones,
      }),
    }).catch(() => {});
  }

  function scheduleDesktopStateReport() {
    if (!globalThis.__QINGXIAO_DESKTOP_WINDOW__ || !active) return;
    clearTimeout(desktopStateTimer);
    desktopStateTimer = setTimeout(reportDesktopWindowState, 140);
  }

  let settingsWrites = Promise.resolve();
  function saveSettings(changes) {
    const write = settingsWrites.then(async () => {
      const result = await fetch(`${base}/settings`, {
        method: 'PUT', signal: pending.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      });
      if (!result.ok) throw Error('Setting not saved');
      const saved = await result.json();
      for (const [key, value] of Object.entries(changes)) {
        if (JSON.stringify(saved[key]) !== JSON.stringify(value)) throw Error('Setting not saved');
      }
      return saved;
    });
    settingsWrites = write.catch(() => {});
    return write;
  }

  function installInteraction(root, model, sleep, standalone, resizePet) {
    const canvas = app.view;
    const signal = pending.signal;
    const listen = (target, type, handler) => target.addEventListener(type, handler, { capture: true, signal });
    const pixel = new Uint8Array(4);
    const clickMotion = clickMotions[root.dataset.form];
    const tapBag = tapMotion.createTapResponses();
    const motionManager = model.internalModel.motionManager;
    const core = model.internalModel.coreModel;
    let preview;
    let showPreviewStatus;
    let pointer;
    let consumedClick;
    let frame = 0;
    let actionTimer;
    let actionElapsed = 0;
    let placement;
    let goal;
    let appearanceError;
    let positionFailed = false;
    let cursorFrame = 0;
    let cursorCandidate;
    let touchControls;
    let diaryNote,diaryTimeout,lastDiary='';
    let studioTimer,studioObserver,studioDraws=0;
    let hitOverlay,wantsOverlay=false,maskStamp=-Infinity;
    let touchMark, touchAnimation, touchSerial=0;
    let paintVersion=0, priorPixel;
    const notePaint=()=>{paintVersion++;if(root.dataset.action==='studio')studioDraws++;};
    app.renderer.on('postrender',notePaint);

    function clearStudio(){
      clearTimeout(studioTimer);studioTimer=undefined;
      if(root.dataset.action!=='studio')return;
      delete root.dataset.action;delete root.dataset.demo;delete root.dataset.studioMove;
      performer?.handoff();
    }
    function startStudio(id,{fallback=false}={}){
      if(playbackBlocked()||deskStatus.pass||dragging||pointer||reducedMotion.matches
        ||root.dataset.sleeping==='true'||root.dataset.reaction&&root.dataset.reaction!=='idle')return '';
      const m=studioTools.studioMove(id,root.dataset.form,{fallback});
      if(!m||desktopShell&&isQuiet()&&['tidy','scroll'].includes(m.id))return '';
      clearStudio();
      cancelPreview();
      stopClickReaction(false);
      clearTimeout(actionTimer);
      performer?.handoff();performer?.mark();
      studioDraws=0;root.dataset.demo=m.pose;root.dataset.studioMove=m.id;root.dataset.action='studio';
      studioTimer=setTimeout(clearStudio,m.ms+80);
      syncPlayback();
      return m.id;
    }

    function drawTouchOverlay() {
      if(!wantsOverlay||!trial||!hitOverlay)return;
      if(playbackBlocked()||root.dataset.action||dragging){
        hitOverlay.hidden=true;return;
      }
      const gl=app.renderer.gl,w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
      if(!w||!h||gl.isContextLost())return;
      app.render();
      const bytes=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
      hitOverlay.width=w;hitOverlay.height=h;
      const ctx=hitOverlay.getContext('2d'),im=ctx.createImageData(w,h),b=canvas.getBoundingClientRect();
      const ink={head:[88,226,197,61],body:[95,152,255,64],charm:[247,172,53,136]};
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const k=4*(y*w+x),k0=4*((h-1-y)*w+x);
        const zone=presence.charmHit((x+.5)/w,(y+.5)/h,b.width,b.height,bytes[k0+3]>=48);
        if(zone)im.data.set(ink[zone],k);
      }
      ctx.putImageData(im,0,0);hitOverlay.hidden=false;maskStamp=performance.now();
    }
    function showTouchOverlay(value){
      wantsOverlay=value===true;
      if(!wantsOverlay){if(hitOverlay)hitOverlay.hidden=true;return;}
      if(!hitOverlay){
        hitOverlay=document.createElement('canvas');
        hitOverlay.setAttribute('aria-hidden','true');hitOverlay.className='qx-touch-map';
        root.append(hitOverlay);
      }
      drawTouchOverlay();
    }
    if(trial){
      studioObserver=new MutationObserver(()=>{
        if(wantsOverlay&&root.dataset.action){hitOverlay.hidden=true;}
        else if(wantsOverlay&&performance.now()-maskStamp>52)requestAnimationFrame(drawTouchOverlay);
      });
      studioObserver.observe(root,{attributes:true,attributeFilter:['data-action','data-sleeping']});
    }

    function clearTouchMark() {
      touchAnimation?.cancel();
      touchAnimation=undefined;
      if(touchMark)touchMark.hidden=true;
    }

    function companionStatus(next) {
      const notice=next.notice;
      if(!notice||playbackBlocked())return;
      const key=String(notice.id)+String(Boolean(notice.end));
      if(lastDiary===key)return;
      lastDiary=key;
      if(!diaryNote){
        diaryNote=document.createElement('span');
        diaryNote.className='qx-companion-note';diaryNote.setAttribute('role','status');root.append(diaryNote);
      }
      diaryNote.textContent=notice.end?'陪坐结束了。':'一起坐一会。';
      diaryNote.hidden=false;
      clearTimeout(diaryTimeout);
      diaryTimeout=setTimeout(()=>{diaryNote.hidden=true},notice.end?3400:1650);
      if(!reducedMotion.matches&&!pointer&&!dragging&&root.dataset.sleeping!=='true'&&!root.dataset.action)
        clickReaction('tapNod');
    }
    showCompanion=companionStatus;

    // One composited mark, immediately replaced by each press. No input
    // cooldown, backlog, particle pool, or change to the current rig pose.
    function markTouch(clientX,clientY) {
      const box=root.getBoundingClientRect();
      if(!touchMark){
        touchMark=document.createElement('span');
        touchMark.className='qx-touch-mark';
        touchMark.setAttribute('aria-hidden','true');
        root.append(touchMark);
      }
      touchAnimation?.cancel();
      touchMark.style.left=Math.max(8,Math.min(box.width-8,clientX-box.left))+'px';
      touchMark.style.top=Math.max(8,Math.min(box.height-8,clientY-box.top))+'px';
      touchMark.style.setProperty('--qx-touch-alpha',String(.46+.43*settings.opacity/100));
      touchMark.hidden=false;
      const beat=String(++touchSerial);
      touchMark.dataset.beat=root.dataset.touchId=beat;
      const low=reducedMotion.matches;
      const frames=low ? [
        {opacity:1},{opacity:.32,offset:.32},{opacity:0},
      ] : [
        {opacity:1,scale:.52},{opacity:.69,scale:.83,offset:.25},{opacity:0,scale:1.34},
      ];
      const anim=touchAnimation=touchMark.animate(frames,{duration:low?125:155,fill:'forwards'});
      anim.onfinish=()=>{
        if(touchAnimation!==anim)return;
        clearTouchMark();
      };
    }

    function hitCanvas(clientX, clientY) {
      const box = canvas.getBoundingClientRect();
      const x = (clientX - box.left) / box.width;
      const y = (clientY - box.top) / box.height;
      if (x < 0 || x >= 1 || y < 0 || y >= 1) return null;
      // Draw and read within the same task, before the compositor clears the
      // non-preserved WebGL back buffer. Only inspect clicks within the canvas.
      if (!desktopShell&&!trial) app.render();
      const gl = app.renderer.gl;
      if (!gl || gl.isContextLost()) return null;
      const px=Math.floor(x*gl.drawingBufferWidth),py=gl.drawingBufferHeight-1-Math.floor(y*gl.drawingBufferHeight);
      // Native probe, press and hover may ask about the same exact pixel
      // before a new pose. A second synchronous GPU read isn't needed.
      if(priorPixel?.version!==paintVersion||priorPixel.px!==px||priorPixel.py!==py){
        gl.readPixels(px,py,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        priorPixel={version:paintVersion,px,py,opaque:pixel[3]>=48};
      }
      return presence.charmHit(x,y,box.width,box.height,priorPixel.opaque);
    }

    function hit(event) {
      const target = event.target;
      if (target instanceof Element) {
        if (target.closest('.qx-pet-form-menu, .qx-pet-select-popup, [role="dialog"], [role="alertdialog"], [data-shortcut-modal]')) return null;
        if (event.type !== 'contextmenu' && target.closest(
          'button, a, select, input:is([type="range"], [type="checkbox"], [type="radio"], [type="file"]), [role="button"]',
        )) return null;
      }
      const box = canvas.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom) return null;
      const dialogs = document.querySelectorAll('dialog:modal, [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"], [data-shortcut-modal]');
      if (Array.from(dialogs).some(dialog => dialog.getClientRects().length)) return null;
      return hitCanvas(event.clientX, event.clientY);
    }

    function setDragCursor(cursor = '') {
      if (document.documentElement.style.cursor !== cursor) {
        document.documentElement.style.cursor = cursor;
      }
    }

    function dragCursorAllowed() {
      return !settings.locked && document.body.dataset.qxFocus !== 'on' && document.body.dataset.qxPaused !== 'true';
    }

    function scheduleHoverCursor(event) {
      if (event.pointerType === 'touch') return;
      const overControl = event.target instanceof Element && Boolean(event.target.closest(
        '.qx-pet-form-menu, .qx-pet-select-popup, button, a, select, input, [role="button"], [role="dialog"], [data-shortcut-modal]',
      ));
      cursorCandidate = { x: event.clientX, y: event.clientY, overControl };
      if (cursorFrame) return;
      cursorFrame = requestAnimationFrame(() => {
        cursorFrame = 0;
        const candidate = cursorCandidate;
        cursorCandidate = undefined;
        if (!active || pointer || !candidate || candidate.overControl || !dragCursorAllowed()) {
          setDragCursor();
          return;
        }
        setDragCursor(hitCanvas(candidate.x, candidate.y) ? 'grab' : '');
      });
    }

    function clearHoverCursor() {
      cancelAnimationFrame(cursorFrame);
      cursorFrame = 0;
      cursorCandidate = undefined;
      setDragCursor();
    }

    const stopProbes = desktopShell?.onProbe(({ id, x, y }) => {
      desktopShell.reply(id, Boolean(hitCanvas(x, y)));
    });
    if (desktopShell) listen(document, 'contextmenu', event => {
      if (!hit(event)) return;
      clearHoverCursor();
      consume(event);
      performer?.handoff();
      desktopShell.openMenu();
    });

    function showPosition(x, y) {
      placement = { x, y };
      root.dataset.placed = 'true';
      root.dataset.bubbleBelow = String(y < 43);
      root.style.left = `${x}px`;
      root.style.top = `${y}px`;
      scheduleDesktopStateReport();
    }

    function position(x, y, snap = false) {
      const maxX = Math.max(0, innerWidth - root.offsetWidth);
      const maxY = Math.max(0, innerHeight - root.offsetHeight);
      const limit = (value, max) => {
        const bounded = Math.max(0, Math.min(max, value));
        if (!snap || max < 32) return bounded;
        if (bounded < 20) return 8;
        if (max - bounded < 20) return max - 8;
        return bounded;
      };
      return { x: limit(x, maxX), y: limit(y, maxY) };
    }

    function follow() {
      frame = 0;
      const dx = goal.x - placement.x;
      const dy = goal.y - placement.y;
      if (reducedMotion.matches || Math.hypot(dx, dy) < 0.4) {
        showPosition(goal.x, goal.y);
        return;
      }
      showPosition(placement.x + dx * 0.38, placement.y + dy * 0.38);
      frame = requestAnimationFrame(follow);
    }

    function moveTo(destination) {
      goal = destination;
      if (!frame) follow();
    }

    function settlePosition(point) {
      cancelAnimationFrame(frame);
      frame = 0;
      if (point) {
        goal = position(point.x, point.y);
        showPosition(goal.x, goal.y);
      } else {
        goal = placement = undefined;
        delete root.dataset.placed;
        delete root.dataset.bubbleBelow;
        root.style.removeProperty('left');
        root.style.removeProperty('top');
      }
    }

    function trialPlacement() {
      const current=placement||{x:(innerWidth-root.offsetWidth)/2,y:(innerHeight-root.offsetHeight)*.60};
      goal=position(current.x,current.y);
      showPosition(goal.x,goal.y);
    }

    function applyAppearance() {
      root.dataset.corner = settings.corner;
      canvas.style.opacity = settings.opacity / 100;
      resizePet(settings.height);
      if(trial)trialPlacement();
      else settlePosition(settings.position);
    }

    applyExternalSettings = next => {
      if (!active || !next || typeof next !== 'object') return;
      const previousForm = settings.form;
      Object.assign(settings, next);
      if (!trial && Object.hasOwn(next, 'motionPack')) consumeMotionPack(next.motionPack);
      if (!trial && !globalThis.__QINGXIAO_DESKTOP_WINDOW__) root.hidden = settings.displayMode === 'desktop';
      if (previousForm !== settings.form) {
        const restore = settings.position ?? goal ?? placement;
        dispose();
        void mountPet(restore);
        return;
      }
      applyAppearance();
      refreshQuiet?.();
      syncReaction?.(root.dataset.reaction === 'complete');
      syncPlayback?.();
    };

    function consume(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    if (!standalone) {
      const menu = document.createElement('div');
      menu.className = 'qx-pet-form-menu';
      menu.id = 'qx-pet-menu';
      menu.hidden = true;
      menu.setAttribute('role', 'menu');
      menu.setAttribute('aria-label', '桌宠设置菜单');
      const heading = document.createElement('div');
      heading.className = 'qx-pet-menu-heading';
      heading.setAttribute('aria-hidden', 'true');
      const rows = document.createElement('div');
      rows.className = 'qx-pet-menu-rows';
      rows.setAttribute('role', 'presentation');
      const error = document.createElement('span');
      error.className = 'qx-pet-menu-error';
      error.hidden = true;
      error.setAttribute('role', 'status');
      error.textContent = '形态保存失败，请重试。';
      const buttons = Object.entries(forms).map(([form, [, label]]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = -1;
        button.textContent = label;
        button.dataset.form = form;
        button.setAttribute('role', 'menuitemradio');
        button.setAttribute('aria-checked', String(form === root.dataset.form));
        button.addEventListener('click', async () => {
          if (form === root.dataset.form) { closeMenu(); return; }
          error.hidden = true;
          for (const option of buttons) option.disabled = true;
          try {
            await saveSettings({ form });
          } catch {
            if (!active) return;
            for (const option of buttons) option.disabled = false;
            error.hidden = false;
            button.focus({ preventScroll: true });
            return;
          }
          if (!active) return;
          const positionToRestore = settings.position ?? goal ?? placement;
          closeMenu();
          dispose();
          void mountPet(positionToRestore);
        }, { signal });
        return button;
      });
      menu.append(heading, rows, error);
      root.append(menu);
      root.tabIndex = 0;
      root.setAttribute('aria-label', '桌宠，按回车打开设置菜单');
      root.setAttribute('aria-haspopup', 'menu');
      root.setAttribute('aria-controls', menu.id);
      root.setAttribute('aria-expanded', 'false');

      let previousFocus;
      let page;
      let anchor;
      const desktopWindow = Boolean(globalThis.__QINGXIAO_DESKTOP_WINDOW__);

      async function requestFullSettings(target = 'appearance') {
        if (!desktopWindow) {
          rememberSettingsTarget(target);
          window.dispatchEvent(new Event('qingxiao-pet:open-settings'));
          return;
        }
        const response = await fetch(`${base}/open-settings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target }),
        });
        if (!response.ok) {
          let message = '无法打开 DSH 设置，请确认 DSH 正在运行。';
          try { message = (await response.json())?.message || message; } catch {}
          throw new Error(message);
        }
      }

      async function openSettingsFromMenu(trigger, target = 'appearance') {
        error.hidden = true;
        if (!desktopWindow) {
          closeMenu(false);
          root.focus({ preventScroll: true });
          rememberSettingsTarget(target);
          window.dispatchEvent(new Event('qingxiao-pet:open-settings'));
          return;
        }
        if (trigger) trigger.disabled = true;
        try {
          await requestFullSettings(target);
          closeMenu(false);
        } catch (caught) {
          if (!active) return;
          if (trigger) trigger.disabled = false;
          error.textContent = caught?.message || '设置窗口打开失败，请重试。';
          error.hidden = false;
          placeMenu();
          trigger?.focus({ preventScroll: true });
        }
      }

      function menuRow(label, hint) {
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = -1;
        button.setAttribute('role', 'menuitem');
        const title = document.createElement('span');
        title.className = 'qx-pet-menu-label';
        title.textContent = label;
        button.append(title);
        if (hint) {
          const detail = document.createElement('small');
          detail.textContent = hint;
          button.append(detail);
        }
        return button;
      }

      const back = menuRow('返回主菜单');
      back.className = 'qx-pet-menu-back';
      const appearanceBack = document.createElement('button');
      appearanceBack.type = 'button';
      appearanceBack.className = 'qx-pet-menu-back';
      appearanceBack.textContent = '‹ 返回主菜单';
      const appearance = document.createElement('div');
      appearance.className = 'qx-pet-appearance';

      function range(panel, label, min, max, unit, preview, change) {
        const field = document.createElement('label');
        const title = document.createElement('span');
        title.textContent = label;
        const value = document.createElement('output');
        value.setAttribute('aria-hidden', 'true');
        title.append(value);
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = String(min);
        slider.max = String(max);
        slider.setAttribute('aria-label', label);
        const show = number => {
          slider.value = String(number);
          value.textContent = `${number}${unit}`;
          slider.setAttribute('aria-valuetext', value.textContent);
        };
        slider.addEventListener('input', () => {
          show(slider.valueAsNumber);
          preview?.(slider.valueAsNumber);
        }, { signal });
        slider.addEventListener('change', () => change(slider.valueAsNumber), { signal });
        field.append(title, slider);
        panel.append(field);
        return { show, slider, field };
      }

      function groupTitle(panel, title, hint) {
        const block = document.createElement('div');
        block.className = 'qx-pet-menu-subhead';
        const strong = document.createElement('strong');
        strong.textContent = title;
        block.append(strong);
        if (hint) {
          const small = document.createElement('small');
          small.textContent = hint;
          block.append(small);
        }
        panel.append(block);
        return block;
      }

      function segmented(panel, label, options, pick) {
        const wrap = document.createElement('div');
        wrap.className = 'qx-pet-segmented-field';
        const caption = document.createElement('span');
        caption.className = 'qx-pet-field-label';
        caption.textContent = label;
        const choices = document.createElement('div');
        choices.className = 'qx-pet-segmented';
        choices.setAttribute('role', 'radiogroup');
        choices.setAttribute('aria-label', label);
        const buttons = options.map(([value, title]) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.value = value;
          button.setAttribute('role', 'radio');
          button.textContent = title;
          button.addEventListener('click', () => pick(value, button), { signal });
          choices.append(button);
          return button;
        });
        choices.addEventListener('keydown', event => {
          const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
          if (!step) return;
          event.preventDefault();
          const enabled = buttons.filter(button => !button.disabled);
          const current = enabled.indexOf(document.activeElement);
          const next = enabled[(current + step + enabled.length) % enabled.length];
          next?.focus({ preventScroll: true });
          next?.click();
        }, { signal });
        wrap.append(caption, choices);
        panel.append(wrap);
        return { wrap, buttons };
      }

      groupTitle(appearance, '显示与形态', '与完整设置中的外观页保持同步');
      const displayPicker = segmented(appearance, '显示位置', [
        ['window', 'DSH 窗口内'], ['desktop', '电脑任意位置'],
      ], async (value, button) => {
        if (value === settings.displayMode) return;
        button.blur();
        await commitAppearance({ displayMode: value });
        if (settings.displayMode === value) closeMenu(false);
      });
      const formPicker = segmented(appearance, '角色形态', Object.entries(forms).map(([id, [, label]]) => [id, label]),
        async (value, button) => {
          if (value === root.dataset.form) return;
          error.hidden = true;
          const controls = formPicker.buttons;
          for (const item of controls) item.disabled = true;
          try {
            await saveSettings({ form: value });
          } catch {
            if (!active) return;
            for (const item of controls) item.disabled = false;
            error.textContent = '形态保存失败，请重试。';
            error.hidden = false;
            placeMenu();
            button.focus({ preventScroll: true });
            return;
          }
          if (!active) return;
          const positionToRestore = settings.position ?? goal ?? placement;
          closeMenu(false);
          dispose();
          void mountPet(positionToRestore);
        });

      const size = range(appearance, '角色大小', 120, 400, ' px', height => {
        resizePet(height);
        if (goal) settlePosition(goal);
      }, height => commitAppearance({ height }));
      const opacity = range(appearance, '不透明度', 30, 100, '%', value => {
        canvas.style.opacity = value / 100;
      }, opacity => commitAppearance({ opacity }));
      groupTitle(appearance, '放置与精度', '与完整设置使用相同名称和数值');
      const corner = document.createElement('select');
      corner.setAttribute('aria-label', '停靠位置');
      for (const [value, label] of Object.entries({
        free: '自由摆放', tl: '左上角', tr: '右上角', bl: '左下角', br: '右下角',
      })) corner.add(new Option(label, value));
      corner.firstElementChild.disabled = true;
      corner.addEventListener('change', () => commitAppearance({ corner: corner.value, position: null }), { signal });
      const lock = document.createElement('input');
      lock.type = 'checkbox';
      lock.addEventListener('change', () => commitAppearance({ locked: lock.checked }), { signal });
      function inlineField(panel, label, control) {
        const field = document.createElement('label');
        field.className = 'qx-pet-appearance-row';
        field.append(label, control);
        if (control instanceof HTMLSelectElement) selectUi.prepare(control, root);
        panel.append(field);
      }
      inlineField(appearance, '停靠位置', corner);
      inlineField(appearance, '锁定位置', lock);
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = '重置外观与位置';
      reset.addEventListener('click', () => commitAppearance({
        height: 200, corner: 'br', position: null, locked: false, opacity: 100,
      }), { signal });
      appearance.append(reset);
      const preciseButton = document.createElement('button');
      preciseButton.type = 'button';
      preciseButton.className = 'qx-pet-wide-link';
      preciseButton.textContent = '精确摆放…';
      preciseButton.addEventListener('click', () => void openSettingsFromMenu(preciseButton, 'precision'), { signal });
      const preciseHint = document.createElement('small');
      preciseHint.className = 'qx-pet-menu-note';
      preciseHint.textContent = '按主屏、副屏与九宫格微调落点。';
      appearance.insertBefore(preciseButton, formPicker.wrap);
      appearance.insertBefore(preciseHint, formPicker.wrap);

      function refreshAppearance() {
        size.show(settings.height);
        opacity.show(settings.opacity);
        corner.value = settings.position ? 'free' : settings.corner;
        lock.checked = settings.locked;
        const displayAvailable = settings.capabilities?.desktopMode !== false;
        for (const button of displayPicker.buttons) {
          const selected = button.dataset.value === settings.displayMode;
          button.setAttribute('aria-checked', String(selected));
          button.disabled = button.dataset.value === 'desktop' && !displayAvailable;
        }
        for (const button of formPicker.buttons) {
          button.setAttribute('aria-checked', String(button.dataset.value === root.dataset.form));
        }
        appearanceError(positionFailed);
      }
      function showSettingsError(failed) {
        error.textContent = '设置保存失败，请重试。';
        error.hidden = !failed;
        if (!menu.hidden) placeMenu();
      }
      appearanceError = failed => { if (page?.appearance) showSettingsError(failed); };
      async function commitPanel(panel, changes, apply, refresh) {
        const focused = document.activeElement;
        const controls = panel.querySelectorAll('input, select, button');
        for (const control of controls) control.disabled = true;
        error.hidden = true;
        let failed = false;
        try {
          await saveSettings(changes);
          if (!active) return;
          Object.assign(settings, changes);
          if (Object.hasOwn(changes, 'position')) positionFailed = false;
        } catch {
          failed = true;
        } finally {
          for (const control of controls) control.disabled = false;
          if (active && !menu.hidden && panel.isConnected && document.activeElement === document.body) focused.focus();
        }
        if (!active) return;
        apply();
        if (!active) return;
        refresh();
        if (panel.isConnected) showSettingsError(failed || (page?.appearance && positionFailed));
      }
      function commitAppearance(changes) {
        return commitPanel(appearance, changes, applyAppearance, refreshAppearance);
      }

      const standby = document.createElement('div');
      standby.className = 'qx-pet-appearance';
      function choice(key, label, options) {
        const select = document.createElement('select');
        select.setAttribute('aria-label', label);
        for (const [value, title] of options) select.add(new Option(title, value));
        select.addEventListener('change', () => {
          const value = key === 'sleepMinutes' ? Number(select.value) : select.value;
          commitStandby({ [key]: value });
        }, { signal });
        inlineField(standby, label, select);
        return select;
      }
      groupTitle(standby, '视线与跟随', '控制角色是否追随鼠标，以及转头幅度');
      const desktopHost = location.protocol === 'dsh-app:' && !desktopWindow;
      let lastFollow = desktopHost ? 'screen' : 'window';
      const followOn = document.createElement('input');
      followOn.type = 'checkbox';
      followOn.setAttribute('role', 'switch');
      followOn.setAttribute('aria-label', '跟随鼠标');
      followOn.addEventListener('change', () => {
        commitStandby({ gazeMode: followOn.checked ? lastFollow : 'off' });
      }, { signal });
      inlineField(standby, '跟随鼠标', followOn);
      const followScope = choice('gazeMode', '跟随范围', desktopHost
        ? [['screen', '整个屏幕'], ['window', '仅角色窗口']]
        : [['window', '仅角色窗口']]);
      const eyes = range(standby, '视线跟随', 0, 100, '%', undefined, eyeFollow => commitStandby({ eyeFollow }));
      const head = range(standby, '头部跟随', 0, 100, '%', undefined, headFollow => commitStandby({ headFollow }));
      const gazeNote = document.createElement('small');
      gazeNote.className = 'qx-pet-menu-note';
      gazeNote.textContent = '电脑任意位置模式下暂不启用鼠标视线跟随。';
      standby.append(gazeNote);
      groupTitle(standby, '睡眠与性能', '空闲休息、帧率与临时状态');
      const sleepDelay = choice('sleepMinutes', '自动睡眠', [
        ['0', '关闭'], ['1', '1 分钟'], ['3', '3 分钟'], ['5', '5 分钟'], ['10', '10 分钟'],
      ]);
      const animation = choice('animationMode', '动画帧率', [
        ['balanced', '流畅 · 最高 60 帧'], ['low', '省电 · 15 fps'], ['auto', '随电源调整'],
      ]);
      const sleepToggle = document.createElement('button');
      sleepToggle.type = 'button';
      sleepToggle.className = 'qx-pet-wide-link';
      sleepToggle.addEventListener('click', () => {
        if (root.dataset.sleeping === 'true') sleep.wake();
        else sleep.rest();
        refreshStandby();
      }, { signal });
      standby.append(sleepToggle);
      groupTitle(standby, '安静与勿扰', '固定时段暂停会话动作与气泡，不改变角色设置');
      const quietMode = document.createElement('select');
      quietMode.setAttribute('aria-label', '定时安静');
      for (const [value, label] of [['off', '不安排'], ['weekdays', '仅工作日'], ['daily', '每天']]) {
        quietMode.add(new Option(label, value));
      }
      inlineField(standby, '定时安静', quietMode);
      const quietTime = (label, fallback) => {
        const input = document.createElement('input');
        input.type = 'time';
        input.value = fallback;
        input.setAttribute('aria-label', label);
        inlineField(standby, label, input);
        return input;
      };
      const quietFrom = quietTime('开始时间', '22:00');
      const quietTo = quietTime('结束时间', '07:00');
      const quietScheduleValue = () => ({
        mode: quietMode.value,
        from: quietFrom.value || '22:00',
        to: quietTo.value || '07:00',
      });
      const commitQuietSchedule = () => commitStandby({ quietSchedule: quietScheduleValue() });
      quietMode.addEventListener('change', commitQuietSchedule, { signal });
      quietFrom.addEventListener('change', commitQuietSchedule, { signal });
      quietTo.addEventListener('change', commitQuietSchedule, { signal });
      const quietStatus = document.createElement('div');
      quietStatus.className = 'qx-pet-quiet-status';
      quietStatus.setAttribute('role', 'status');
      standby.append(quietStatus);
      const quietToggle = document.createElement('button');
      quietToggle.type = 'button';
      quietToggle.className = 'qx-pet-wide-link';
      quietToggle.addEventListener('click', () => {
        const quietUntil = settings.quietUntil > Date.now() ? 0 : Date.now() + 3600000;
        commitPanel(standby, { quietUntil }, refreshQuiet, refreshStandby);
      }, { signal });
      const quietOverride = document.createElement('button');
      quietOverride.type = 'button';
      quietOverride.className = 'qx-pet-wide-link';
      quietOverride.textContent = '本时段暂时恢复';
      quietOverride.addEventListener('click', async () => {
        error.hidden = true;
        quietOverride.disabled = true;
        try {
          const response = await fetch(`${base}/ui/quiet-override`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          });
          if (!response.ok) throw new Error();
          const state = await response.json();
          const until = Number(state?.quiet?.ignoreUntil);
          if (Number.isFinite(until) && until > Date.now()) bypassQuietUntil = until;
          refreshQuiet();
        } catch {
          if (!active) return;
          error.textContent = '本时段暂时恢复失败，请重试。';
          error.hidden = false;
        } finally {
          quietOverride.disabled = false;
          if (!menu.hidden) placeMenu();
        }
      }, { signal });
      const focus = document.createElement('input');
      focus.type = 'checkbox';
      focus.addEventListener('change', () => {
        commitStandby({ quietOnFocus: focus.checked });
      }, { signal });
      inlineField(standby, '专注时自动安静', focus);
      standby.append(quietToggle, quietOverride);

      function refreshStandby() {
        const gazeDisabled = desktopWindow || settings.displayMode === 'desktop';
        if (settings.gazeMode !== 'off') {
          lastFollow = !desktopHost && settings.gazeMode === 'screen' ? 'window' : settings.gazeMode;
        }
        followOn.checked = settings.gazeMode !== 'off';
        followOn.disabled = gazeDisabled;
        followScope.value = lastFollow;
        followScope.disabled = gazeDisabled || !followOn.checked;
        eyes.slider.disabled = gazeDisabled || !followOn.checked;
        head.slider.disabled = gazeDisabled || !followOn.checked;
        gazeNote.hidden = !gazeDisabled;
        eyes.show(settings.eyeFollow);
        head.show(settings.headFollow);
        sleepDelay.value = String(settings.sleepMinutes);
        animation.value = settings.animationMode;
        const quiet = settings.quietSchedule || {};
        quietMode.value = quiet.mode || 'off';
        quietFrom.value = quiet.from || '22:00';
        quietTo.value = quiet.to || '07:00';
        const quietTimeDisabled = quietMode.value === 'off';
        quietFrom.disabled = quietTimeDisabled;
        quietTo.disabled = quietTimeDisabled;
        quietOverride.disabled = quietTimeDisabled;
        focus.checked = settings.quietOnFocus !== false;
        const timed = settings.quietUntil > Date.now();
        const focused = focusQuiet();
        const buttonText = timed ? '结束计时安静' : '安静 1 小时';
        if (quietToggle.textContent !== buttonText) quietToggle.textContent = buttonText;
        let status;
        if (timed) {
          const end = new Date(settings.quietUntil).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
          status = focused ? `安静至 ${end} · 专注中` : `安静至 ${end}`;
        } else {
          const scheduled = schedule?.quietWindow(settings.quietSchedule, new Date(), bypassQuietUntil)?.active;
          status = scheduled ? '定时安静已生效' : focused ? '专注模式下，会话反馈已暂停' : '只暂停会话动作和气泡';
        }
        if (quietStatus.textContent !== status) quietStatus.textContent = status;
        refreshSleepButton();
      }
      function refreshSleepButton() {
        sleepToggle.textContent = root.dataset.sleeping === 'true' ? '唤醒桌宠' : '现在休息';
      }
      const sleepState = new MutationObserver(refreshSleepButton);
      sleepState.observe(root, { attributes: true, attributeFilter: ['data-sleeping'] });
      signal.addEventListener('abort', () => sleepState.disconnect(), { once: true });
      function commitStandby(changes) {
        return commitPanel(standby, changes, () => {
          if (Object.hasOwn(changes, 'sleepMinutes')) sleep.refreshTimer();
          if (Object.hasOwn(changes, 'quietSchedule') || Object.hasOwn(changes, 'quietOnFocus')) refreshQuiet();
          syncPlayback();
        }, refreshStandby);
      }

      const display = document.createElement('div');
      display.className = 'qx-pet-appearance';
      groupTitle(display, '桌面窗口行为', '以下三项仅在“电脑任意位置”模式生效');
      const desktopSwitch = (label, key) => {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('role', 'switch');
        input.setAttribute('aria-label', label);
        input.addEventListener('change', () => commitPanel(display, { [key]: input.checked }, () => {}, refreshDisplay), { signal });
        inlineField(display, label, input);
        return input;
      };
      const autoHide = desktopSwitch('全屏时隐藏', 'autoHideFullscreen');
      const alwaysOnTop = desktopSwitch('保持置顶', 'alwaysOnTop');
      const startAtLogin = desktopSwitch('开机启动', 'startAtLogin');
      const desktopNote = document.createElement('small');
      desktopNote.className = 'qx-pet-menu-note';
      desktopNote.textContent = '置顶与全屏隐藏由独立桌面宿主执行；开机启动需随 DSH 启动。';
      display.append(desktopNote);

      groupTitle(display, '视觉与预览', '与完整设置中的视觉选项同步');
      const styleMode = document.createElement('select');
      styleMode.setAttribute('aria-label', '界面对比');
      styleMode.add(new Option('形态配色', 'theme'));
      styleMode.add(new Option('清晰对比', 'contrast'));
      styleMode.addEventListener('change', () => commitPanel(display, { styleMode: styleMode.value }, () => {}, refreshDisplay), { signal });
      inlineField(display, '界面对比', styleMode);
      const sceneLight = document.createElement('input');
      sceneLight.type = 'checkbox';
      sceneLight.setAttribute('role', 'switch');
      sceneLight.addEventListener('change', () => commitPanel(display, { sceneLight: sceneLight.checked }, () => {}, refreshDisplay), { signal });
      inlineField(display, '预览背景随时间变色', sceneLight);

      groupTitle(display, '临时状态与更多', '不会改动已保存的外观与位置');
      const companionButton=document.createElement('button');
      companionButton.type='button';
      companionButton.className='qx-pet-wide-link';
      const companionLabel=refreshCompanionButton=()=>{
        companionButton.textContent=deskStatus.companion?'结束陪坐':'陪坐 25 分钟';
      };
      companionButton.addEventListener('click',()=>{
        if(!companionClock)return;
        if(companionClock.active('companion'))companionClock.clear('companion');
        else companionClock.begin('companion');
        companionLabel();
      },{signal});
      companionLabel();
      const hide = document.createElement('button');
      hide.type = 'button';
      hide.className = 'qx-pet-wide-link';
      hide.textContent = '暂时隐藏';
      hide.addEventListener('click', () => commitPanel(display, { hidden: true }, () => {
        if (!settings.hidden) return;
        closeMenu();
        dispose();
        void mountPet(undefined, true);
      }, refreshDisplay), { signal });
      const restoreHint = document.createElement('small');
      restoreHint.className = 'qx-pet-menu-note';
      restoreHint.textContent = '可在工作区右下角重新显示。';
      const advancedButton = document.createElement('button');
      advancedButton.type = 'button';
      advancedButton.className = 'qx-pet-wide-link';
      advancedButton.textContent = '偏好卡与离线自检…';
      advancedButton.addEventListener('click', () => void openSettingsFromMenu(advancedButton, 'prefs-card'), { signal });
      display.append(companionButton, hide, restoreHint, advancedButton);

      function refreshDisplay() {
        const desktopMode = settings.displayMode === 'desktop' && settings.capabilities?.desktopMode !== false;
        autoHide.checked = settings.autoHideFullscreen !== false;
        alwaysOnTop.checked = settings.alwaysOnTop !== false;
        startAtLogin.checked = settings.startAtLogin === true;
        autoHide.disabled = !desktopMode;
        alwaysOnTop.disabled = !desktopMode;
        startAtLogin.disabled = true;
        styleMode.value = settings.styleMode === 'contrast' ? 'contrast' : 'theme';
        sceneLight.checked = settings.sceneLight === true;
        restoreHint.textContent = desktopWindow
          ? '可在桌面桌宠上重新显示。'
          : '可在 DSH 工作区右下角重新显示。';
      }
      refreshQuietPanel = refreshStandby;

      const interactions = document.createElement('div');
      interactions.className = 'qx-pet-appearance qx-pet-interactions';
      const grid = document.createElement('div');
      grid.className = 'qx-pet-action-grid';
      const previewStatus = document.createElement('small');
      previewStatus.className = 'qx-pet-action-status';
      previewStatus.setAttribute('role', 'status');
      showPreviewStatus = (text = '') => {
        previewStatus.textContent = text;
        previewStatus.hidden = !text;
        if (!menu.hidden && page?.interaction) placeMenu();
      };
      for (const [label, action] of [
        ['摸头', 'head'], ['打招呼', 'Greeting'], ['眨眼', 'Blink'],
        ['点头', 'Nod'], ['摇头', 'Shake'], ['思考', 'Thinking'],
        ['完成', 'Complete'], ['说话', 'Talk'],
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.addEventListener('click', () => {
          if (pointer || dragging) return;
          if (reducedMotion.matches || document.body.dataset.qxPaused === 'true' || document.body.dataset.qxFocus === 'on') {
            showPreviewStatus('当前动画暂停。');
            return;
          }
          performer?.handoff();
          if (action === 'head') {
            sleep.wake();
            clickReaction(action, label);
            return;
          }
          void playPreview(action, label);
        }, { signal });
        grid.append(button);
      }
      const stop = document.createElement('button');
      stop.type = 'button';
      stop.textContent = '停止预览';
      stop.addEventListener('click', () => {
        performer?.handoff();
        cancelPreview();
        stopClickReaction();
        showPreviewStatus();
      }, { signal });
      groupTitle(interactions, '动作与声音', '决定点击头部、身体和玉饰时的回应');
      const touchSelect=document.createElement('select');
      touchSelect.setAttribute('aria-label','点击回应');
      for(const [key,label] of Object.entries(tapMotion.touchStyles))touchSelect.add(new Option(label,key));
      inlineField(interactions,'点击回应',touchSelect);
      const advancedTouch=document.createElement('details');
      advancedTouch.className='qx-pet-advanced';
      const summaryTouch=document.createElement('summary');
      summaryTouch.textContent='选择要保留的动作';
      advancedTouch.append(summaryTouch);
      const allowTouch=Object.entries(tapMotion.touchCues).map(([id,name])=>{
        const label=document.createElement('label');
        label.className='qx-pet-check-row';
        const box=document.createElement('input');
        box.type='checkbox';
        label.append(name,box);
        advancedTouch.append(label);
        return {id,box};
      });
      function applyTouchPrefs(){
        const changes={
          tapStyle:touchSelect.value,
          tapDisabled:allowTouch.filter(v=>!v.box.checked).map(v=>v.id),
        };
        commitPanel(interactions,changes,()=>{},refreshInteractions);
      }
      touchSelect.addEventListener('change',applyTouchPrefs,{signal});
      for(const {box} of allowTouch)box.addEventListener('change',applyTouchPrefs,{signal});
      const opener=document.createElement('button');
      opener.type='button';opener.textContent='键盘互动';opener.className='qx-pet-wide-link';
      const touchArea=document.createElement('div');
      touchArea.className='qx-touch-controls';touchArea.id='qx-dsh-touch-controls';
      touchControls=buildTouchControl({opener,panel:touchArea,touch:keyboardTouch,available:keyboardZones,signal,
        onLayout:()=>{if(!menu.hidden&&page?.interaction)placeMenu();}});
      const soundOn=document.createElement('input');soundOn.type='checkbox';soundOn.setAttribute('role','switch');soundOn.setAttribute('aria-label','播放原创轻弦声');
      soundOn.addEventListener('change',()=>commitPanel(interactions,{tapAudio:soundOn.checked},()=>{if(!soundOn.checked)touchSound?.stop();},refreshInteractions),{signal});
      const volume=range(document.createElement('div'),'短音音量',0,100,'%',undefined,
        tapVolume=>commitPanel(interactions,{tapVolume},()=>{},refreshInteractions));
      interactions.append(advancedTouch);
      inlineField(interactions,'播放原创轻弦声',soundOn);
      interactions.append(volume.field,opener,touchArea);
      groupTitle(interactions, '会话反馈', '只接收思考与完成状态，不读取聊天正文');
      const agentReactions=document.createElement('input');
      agentReactions.type='checkbox';agentReactions.setAttribute('role','switch');agentReactions.setAttribute('aria-label','会话反应');
      agentReactions.addEventListener('change',()=>{
        const changes={agentReactions:agentReactions.checked};
        if(agentReactions.checked&&!settings.thinkingFeedback&&!settings.completionFeedback){
          changes.thinkingFeedback=true;changes.completionFeedback=true;
        }
        commitPanel(interactions,changes,()=>syncReaction?.(root.dataset.reaction==='complete'),refreshInteractions);
      },{signal});
      inlineField(interactions,'会话反应',agentReactions);
      const feedbackControls = feedbackOptions.map(({ key, state, label }) => {
        const field = document.createElement('label');
        field.className = 'qx-pet-appearance-row qx-pet-feedback-row';
        const description = document.createElement('span');
        description.textContent = label;
        const line = document.createElement('small');
        line.textContent = reactionLines[state];
        description.append(line);
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.setAttribute('role', 'switch');
        checkbox.setAttribute('aria-label', label);
        checkbox.addEventListener('change', () => {
          commitPanel(interactions, { [key]: checkbox.checked }, () => syncReaction?.(root.dataset.reaction === 'complete'), refreshInteractions);
        }, { signal });
        field.append(description, checkbox);
        interactions.append(field);
        return { key, checkbox };
      });
      groupTitle(interactions, '动作预览', '只在当前页面播放，不会改动角色设置');
      interactions.append(grid, stop, previewStatus);
      function refreshInteractions() {
        agentReactions.checked=settings.agentReactions!==false;
        for (const { key, checkbox } of feedbackControls) {
          checkbox.checked=settings.agentReactions!==false&&settings[key]!==false;
          checkbox.disabled=settings.agentReactions===false;
        }
        touchSelect.value=settings.tapStyle||'balanced';
        soundOn.checked=settings.tapAudio===true;volume.show(settings.tapVolume??25);volume.slider.disabled=!soundOn.checked;
        for(const {id,box} of allowTouch)box.checked=!(settings.tapDisabled||[]).includes(id);
      }
      showPreviewStatus();

      function settingsPanel(section) {
        if (section?.interaction) return { content: interactions, refresh: refreshInteractions };
        if (section?.appearance) return { content: appearance, refresh: refreshAppearance };
        if (section?.standby) return { content: standby, refresh: refreshStandby };
        if (section?.desktop) return { content: display, refresh: refreshDisplay };
        return undefined;
      }

      const entries = menuSections.map(section => {
        const entry = menuRow(section.title, section.hint ?? forms[root.dataset.form][1]);
        entry.setAttribute('aria-haspopup', settingsPanel(section) ? 'dialog' : 'menu');
        entry.addEventListener('click', () => showMenu(section), { signal });
        return entry;
      });
      const settingsEntry = menuRow('完整设置…', '打开完整设置、方案与诊断');
      settingsEntry.className = 'qx-pet-settings-entry';
      settingsEntry.addEventListener('click', () => void openSettingsFromMenu(settingsEntry), { signal });
      entries.push(settingsEntry);

      function placeMenu() {
        const { x, y } = anchor;
        const gutter = 6;
        const w = menu.offsetWidth;
        const h = menu.offsetHeight;
        const gap = 8;
        const bounds = page?.interaction ? canvas.getBoundingClientRect() : { left: x, right: x };
        const left = bounds.right + w + gap <= innerWidth - gutter ? bounds.right + gap : bounds.left - w - gap;
        const top = y + h <= innerHeight - gutter ? y : y - h;
        menu.style.left = `${Math.max(gutter, Math.min(left, innerWidth - w - gutter))}px`;
        menu.style.top = `${Math.max(gutter, Math.min(top, innerHeight - h - gutter))}px`;
      }

      function showMenu(section, selected = entries[0]) {
        selectUi.close(false);
        if(page!==section)touchControls?.close(false);
        page = section;
        const panel = settingsPanel(section);
        menu.setAttribute('role', panel ? 'dialog' : 'menu');
        heading.textContent = section?.title ?? '桌宠设置';
        menu.setAttribute('aria-label', section?.title ?? '桌宠设置菜单');
        error.hidden = true;
        if (panel) {
          rows.replaceChildren(appearanceBack, panel.content);
          panel.refresh();
          menu.scrollTop = 0;
          placeMenu();
          appearanceBack.focus();
          return;
        }
        error.textContent = '形态保存失败，请重试。';
        rows.replaceChildren(...(section ? [back, ...buttons] : entries));
        menu.scrollTop = 0;
        placeMenu();
        (section ? buttons.find(button => button.dataset.form === root.dataset.form) : selected).focus();
      }
      function returnToRoot() {
        showMenu(undefined, entries[menuSections.indexOf(page)]);
      }
      back.addEventListener('click', returnToRoot, { signal });
      appearanceBack.addEventListener('click', returnToRoot, { signal });

      let contextFocus;
      function closeMenu(restoreFocus = true) {
        if (menu.hidden) return;
        selectUi.close(false);
        menu.hidden = true;
        root.setAttribute('aria-expanded', 'false');
        touchControls?.close(false);
        if (restoreFocus && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      }

      globalThis.__QINGXIAO_PET_HIT_TEST__ = (clientX, clientY) => {
        if (!active || root.hidden || root.dataset.renderState !== 'ready') return false;
        if (dragging || pointer) return true;
        const target = document.elementFromPoint(clientX, clientY);
        if (target?.closest?.('.qx-pet-form-menu, .qx-pet-select-popup, .qx-pet-dialogue, .qx-pet-reveal, [data-qx-pet-owner] button, [data-qx-pet-owner] input, [data-qx-pet-owner] select')) return true;
        const box = canvas.getBoundingClientRect();
        if (clientX < box.left || clientX >= box.right || clientY < box.top || clientY >= box.bottom) return false;
        return Boolean(hitCanvas(clientX, clientY));
      };

      function openKeyboardMenu() {
        if (!menu.hidden) return;
        previousFocus = root;
        const box = root.getBoundingClientRect();
        anchor = { x: box.right - Math.max(12, box.width * 0.18), y: box.top + Math.max(16, box.height * 0.28) };
        menu.hidden = false;
        root.setAttribute('aria-expanded', 'true');
        showMenu();
      }

      listen(root, 'keydown', event => {
        const opens = event.key === 'Enter' || event.key === ' ' || event.key === 'ContextMenu'
          || (event.key === 'F10' && event.shiftKey);
        if (event.target !== root || !opens || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
        consume(event);
        openKeyboardMenu();
      });

      listen(document, 'contextmenu', event => {
        if (menu.contains(event.target) || event.target?.closest?.('.qx-pet-select-popup')) { consume(event); return; }
        if (pointer || !hit(event) || document.body.dataset.qxFocus === 'on' || document.body.dataset.qxPaused === 'true') return;
        consume(event);
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
          showPosition(goal.x, goal.y);
        }
        if (menu.hidden) {
          // The browser may clear the underlying page's button focus as a
          // right click lands. Remember it before the default pointer action.
          const matched=contextFocus&&performance.now()-contextFocus.time<1800
            &&Math.hypot(event.clientX-contextFocus.x,event.clientY-contextFocus.y)<7;
          previousFocus=matched?contextFocus.element:document.activeElement;
        }
        contextFocus=undefined;
        anchor = { x: event.clientX, y: event.clientY };
        menu.hidden = false;
        root.setAttribute('aria-expanded', 'true');
        showMenu();
      });
      listen(document, 'pointerdown', event => {
        contextFocus=event.button===2?{
          element:document.activeElement,x:event.clientX,y:event.clientY,time:performance.now(),
        }:undefined;
        if (!menu.contains(event.target) && !event.target?.closest?.('.qx-pet-select-popup')) closeMenu(false);
      });
      window.addEventListener('blur', () => closeMenu(false), { signal });
      listen(window, 'resize', () => closeMenu());
      listen(menu, 'keydown', event => {
        if (event.key === 'Escape') {
          if (CSS.supports?.('selector(select:open)') && menu.querySelector('select:open')) return;
          if(touchControls?.contains(event.target))return; // first Escape closes the local toolbar
          consume(event); closeMenu(); return;
        }
        const panel = settingsPanel(page);
        if (panel) {
          // Native controls keep their arrow-key semantics. The back control is
          // not a menu item, so give it the conventional submenu return key.
          if (event.key === 'ArrowLeft' && event.target === appearanceBack) {
            consume(event);
            returnToRoot();
          }
          return;
        }
        if (event.key === 'Tab') { closeMenu(); return; }
        const options = Array.from(rows.querySelectorAll('button:not(:disabled)'));
        const index = options.indexOf(document.activeElement);
        if (event.key === 'ArrowLeft' && page) { consume(event); returnToRoot(); return; }
        if (event.key === 'ArrowRight' && !page && index >= 0 && index < menuSections.length) {
          consume(event);
          showMenu(menuSections[index]);
          return;
        }
        const move = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1
          : event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : null;
        if (move !== null) {
          consume(event);
          options[(move + options.length) % options.length]?.focus();
        }
      });
      listen(document, 'focusin', event => {
        if (event.target === document.body || event.target === document.documentElement) return;
        if (!menu.hidden && settingsPanel(page) && !menu.contains(event.target)
          && !event.target?.closest?.('.qx-pet-select-popup')) closeMenu(false);
      });
    }

    settings.position = standalone ? null : restoredPosition ?? settings.position;
    applyAppearance();

    const expressionManager = motionManager.expressionManager;
    const previewResetParameters = [
      ...new Set(Object.values(previewParameters).flat()),
    ];
    let reactionMotion;

    function clearExpression() {
      if (!expressionManager) return;
      expressionManager.stopAllExpressions();
      // pixi-live2d-display 0.4.0 keeps currentExpression after stopping the
      // queue, which otherwise rejects replaying the same expression.
      expressionManager.currentExpression = undefined;
      expressionManager.reserveExpressionIndex = -1;
    }

    function resetMotionParameters() {
      core.loadParameters();
      for (const id of previewResetParameters) {
        core.setParameterValueById(id, core.getParameterDefaultValue(core.getParameterIndex(id)));
      }
      core.saveParameters();
    }

    function resumeIdle() {
      if (active) void model.motion('Idle', 0);
    }

    const stopPreferences = desktopShell?.onPreferences?.(next => {
      if (!active || next.form !== settings.form) return;
      const oldHeight = settings.height, oldSleep = settings.sleepMinutes;
      Object.assign(settings, next, { position: null });
      if(!settings.tapAudio||!settings.tapVolume)touchSound?.stop();
      root.dataset.corner = settings.corner;
      canvas.style.opacity = String(settings.opacity / 100);
      if (oldHeight !== settings.height) {
        resizePet(settings.height);
        reportDesktopBounds();
      }
      if (!settings.locked && lockHint) lockHint.hidden = true;
      if (oldSleep !== settings.sleepMinutes) {
        if (!settings.sleepMinutes) sleep.wake();
        sleep.refreshTimer();
      }
      refreshQuiet();
      syncPlayback();
    });
    const stopDesktopAction = desktopShell?.onAction(action => {
      if(typeof action==='string'&&action.startsWith('Studio:')){startStudio(action.slice(7));return;}
      if (action === 'wake') { sleep.wake(); return; }
      if (action === 'rest') { if (!pointer && !dragging) sleep.rest(); return; }
      performer?.handoff();
      if (action !== 'stop' && (dragging || pointer || reducedMotion.matches || document.hidden || !shellVisible)) return;
      if (action === 'stop') {
        clearStudio();
        cancelPreview();
        stopClickReaction();
        showPreviewStatus?.();
      } else if (action === 'head') {
        sleep.wake();
        clickReaction(action, '摸头');
      } else {
        const aliases = { body: 'Greeting', R02: 'Complete', LookAround: 'Thinking' };
        const group = aliases[action] ?? action;
        const labels = {
          Greeting: '打招呼', Blink: '眨眼', Nod: '点头', Shake: '摇头',
          Thinking: '思考', Complete: '完成', Talk: '说话',
        };
        if (labels[group]) void playPreview(group, labels[group]);
      }
    });

    function finishPreview({ resume = true } = {}) {
      if (preview && !preview.loading) {
        resetMotionParameters();
      }
      clearExpression();
      preview = undefined;
      delete root.dataset.preview;
      if (root.dataset.action === 'preview') delete root.dataset.action;
      showPreviewStatus?.();
      if (resume) resumeIdle();
    }

    function cancelPreview({ resume = true } = {}) {
      if (!preview) return;
      finishPreview({ resume: false });
      motionManager.stopAllMotions();
      if (resume) resumeIdle();
    }

    async function playPreview(group, label) {
      clearStudio();
      if (root.dataset.reaction && root.dataset.reaction !== 'idle') {
        showPreviewStatus?.('会话反馈结束后可预览。');
        return;
      }
      cancelPreview({ resume: false });
      stopClickReaction();
      motionManager.stopAllMotions();
      performer?.mark();
      clearTimeout(actionTimer);
      sleep.wake();
      const attempt = { group, loading: true };
      preview = attempt;
      root.dataset.action = 'preview';
      root.dataset.preview = group;
      showPreviewStatus?.(`正在预览：${label}`);
      try {
        let started = await model.motion(group, 0);
        if (preview !== attempt || !active) return;
        if (!started) {
          motionManager.stopAllMotions();
          await new Promise(resolve => setTimeout(resolve, 24));
          if (preview !== attempt || !active) return;
          started = await model.motion(group, 0);
        }
        if (preview !== attempt || !active) return;
        if (!started) throw Error('Motion did not start');
        attempt.loading = false;
        attempt.remaining = previewDurations[group] ?? 2600;
      } catch {
        if (preview !== attempt || !active) return;
        cancelPreview();
        showPreviewStatus?.('动作暂时无法播放，请重试。');
      }
    }

    async function setReaction(state) {
      performer?.handoff();
      performer?.mark();
      reactionMotion = undefined;
      motionManager.stopAllMotions();
      clearExpression();
      if (root.dataset.action === 'reaction') delete root.dataset.action;
      if (state === 'idle') {
        resetMotionParameters();
        resumeIdle();
        return;
      }
      const config = {
        thinking: { group: 'Thinking', expression: 'thinking' },
        complete: { group: root.dataset.feedback==='nod'?'Nod':'Blink', expression: root.dataset.feedback==='nod'?'smile':null },
      }[state];
      if (!config) return;
      cancelPreview({ resume: false });
      stopClickReaction();
      clearTimeout(actionTimer);
      const attempt = {
        state,
        ...config,
        loading: true,
        remaining: previewDurations[config.group] ?? 2600,
      };
      reactionMotion = attempt;
      root.dataset.action = 'reaction';
      try {
        let started = await model.motion(config.group, 0);
        if (reactionMotion !== attempt || !active) return;
        if (!started) {
          motionManager.stopAllMotions();
          await new Promise(resolve => setTimeout(resolve, 24));
          if (reactionMotion !== attempt || !active) return;
          started = await model.motion(config.group, 0);
        }
        if (reactionMotion !== attempt || !active) return;
        if (!started) throw Error('Reaction motion did not start');
        attempt.loading = false;
      } catch {
        if (reactionMotion !== attempt || !active) return;
        reactionMotion = undefined;
        if (root.dataset.action === 'reaction') delete root.dataset.action;
        clearExpression();
      }
    }

    function finishReactionMotion(attempt) {
      if (reactionMotion !== attempt) return;
      reactionMotion = undefined;
      if (root.dataset.action === 'reaction') delete root.dataset.action;
      if (root.dataset.reaction === attempt.state && active) {
        if (attempt.expression) void model.expression(attempt.expression);
        else clearExpression();
        resumeIdle();
      }
    }
    const previewState = new MutationObserver(() => {
      desktopShell?.sleepState?.(root.dataset.sleeping === 'true');
      const reaction = root.dataset.reaction;
      if (root.dataset.sleeping === 'true') {
        clearStudio();
        cancelPreview();
        stopClickReaction();
        performer?.handoff();
      } else if (reaction && reaction !== 'idle') {
        cancelPreview();
      }
    });
    previewState.observe(root, { attributes: true, attributeFilter: ['data-sleeping', 'data-reaction'] });
    // A direct gesture can be replaced by an explicit preview or host
    // state. Recalculate economy as soon as ownership changes, not later.
    const touchCadenceState = new MutationObserver(syncPlayback);
    touchCadenceState.observe(root,{attributes:true,attributeFilter:['data-action']});

    function clickReaction(zone, label) {
      if (zone !== 'land' && root.dataset.reaction && root.dataset.reaction !== 'idle') {
        showPreviewStatus?.('会话反馈结束后可预览。');
        return;
      }
      performer?.handoff();
      performer?.mark();
      cancelPreview();
      clearTimeout(actionTimer);
      root.dataset.action = zone;
      actionElapsed = 0;
      showPreviewStatus?.(label ? `正在预览：${label}` : '');
      if (zone === 'land') actionTimer = setTimeout(() => { delete root.dataset.action; }, 650);
      if (zone === 'charm' || zone === 'charmEcho')
        actionTimer = setTimeout(()=>stopClickReaction(), zone==='charm'?1280:560);
      if(tapMotion.isTouchMotion(zone))syncPlayback();
    }

    function stopClickReaction(sync=true) {
      const action=root.dataset.action;
      if (!tapMotion.isTouchMotion(action)) return;
      clearTimeout(actionTimer);
      delete root.dataset.action;
      if(tapMotion.isTapResponse(action))performer?.handoff();
      showPreviewStatus?.();
      if(sync)syncPlayback();
    }

    function tick(delta,rawDelta=delta) {
      if (preview && !preview.loading) {
        preview.remaining -= delta;
        if (preview.remaining <= 0) cancelPreview();
      }
      if (reactionMotion && !reactionMotion.loading) {
        reactionMotion.remaining -= delta;
        if (reactionMotion.remaining <= 0) finishReactionMotion(reactionMotion);
      }
      const action=root.dataset.action;
      if (action === 'head' || action === 'body' || tapMotion.isTapResponse(action)) {
        actionElapsed += rawDelta;
        const limit = tapMotion.tapLength[action] ??
          (action === 'head' ? clickMotion.petDuration : clickMotion.duration);
        if (actionElapsed >= limit || reducedMotion.matches) stopClickReaction();
      }
      performer?.tick(delta,rawDelta);
    }

    let pointerSerial = 0;
    const stopKeyboardTouch=desktopShell?.onKeyboardTouch?.(({id,zone})=>{
      desktopShell.keyboardReceipt(id,keyboardTouch(zone));
    });
    const stopPlaced=desktopShell?.onPlaced?.(({id,dx})=>{
      if (id===pointerSerial) performer?.land(dx);
    });
    if(stopPlaced)signal.addEventListener('abort',stopPlaced,{once:true});
    let lockHint;
    let hintTimer;
    function showLockHint() {
      if (!lockHint) {
        lockHint = document.createElement('span');
        lockHint.className = 'qx-lock-hint';
        lockHint.setAttribute('role', 'status');
        root.append(lockHint);
      }
      lockHint.textContent = desktopShell ? '位置已锁定，右键可解锁' : '已锁定，请到外观与位置解锁';
      lockHint.hidden = false;
      clearTimeout(hintTimer);
      hintTimer = setTimeout(() => { lockHint.hidden = true; }, 1700);
    }

    function startDrag(dx, dy, fromHost = false) {
      if (!pointer || dragging || (!fromHost && Math.hypot(dx, dy) < 5)) return;
      if (pointer.locked) {
        if (!pointer.warned) showLockHint();
        pointer.warned = true;
        return;
      }
      clearStudio();
      if(trial)window.frameElement?.dispatchEvent(new Event('qx-trial-interrupt'));
      cancelPreview();
      clearTouchMark();
      if(tapMotion.isTouchMotion(root.dataset.action))stopClickReaction(false);
      showPreviewStatus?.();
      dragging = true;
      root.dataset.action = 'drag';
      clearTimeout(actionTimer);
      if (desktopShell) {
        if (!fromHost) desktopShell.beginDrag(pointer.serial);
      } else showPosition(pointer.left, pointer.top);
      syncPlayback();
    }

    const stopHostDrag = desktopShell?.onDragState?.(({id, locked}) => {
      if (pointer?.serial !== id) return;
      if (locked) pointer.locked = true;
      startDrag(0, 0, true);
    });
    listen(document, 'pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      // A second real down means an earlier release or capture was lost.
      if (pointer && event.pointerId === pointer.id && event.pointerType === 'mouse') release();
      if (pointer) return;
      consumedClick = undefined;
      if (playbackBlocked()||deskStatus.pass) return;
      if (settings.locked && event.target instanceof Element
        && event.target.closest('input, textarea, [contenteditable="true"], [role="textbox"]')) return;
      const zone = hit(event);
      if (!zone) return;
      const { left, top } = root.getBoundingClientRect();
      pointer = { id: event.pointerId, serial: ++pointerSerial, x: event.clientX, y: event.clientY,
        left, top, zone, screenX:event.screenX, type: event.pointerType, locked: settings.locked, woke: false };
      // Acquire the gesture before waking animates the rig and does a GL draw.
      // Capture may fail when up already arrived; the host still has the sample.
      try { root.setPointerCapture(event.pointerId); } catch { /* release is also observed by the host */ }
      desktopShell?.beginPress(event.clientX, event.clientY, pointer.type, pointer.serial);
      consume(event);
      if (pointer.type !== 'touch' && !pointer.locked) setDragCursor('grabbing');
      pointer.woke = sleep.wake();
    });

    listen(document, 'pointermove', (event) => {
      if (!pointer) {
        scheduleHoverCursor(event);
        return;
      }
      if (pointer.id !== event.pointerId) return;
      if (pointer.type === 'mouse' && (event.buttons & 1) === 0) { release(); return; }
      consume(event);
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      startDrag(dx, dy);
      if (dragging && !desktopShell) moveTo(position(pointer.left + dx, pointer.top + dy));
    });

    function reactToTap(zone,x,y,{woke=false}={}) {
      if(playbackBlocked()||dragging||root.dataset.sleeping==='true')return false;
      markTouch(x,y);
      if(settings.tapAudio&&settings.tapVolume>0&&!isQuiet()&&!reducedMotion.matches&&!deskStatus.pass)
        void touchSound?.play(settings.tapVolume/100);
      // All valid clicks already have visual confirmation. A separate large
      // performance can start only when the rig is free; never interrupt a
      // large motion, defer one, or lock the input.
      if(reducedMotion.matches||woke||root.dataset.action||
        root.dataset.reaction&&root.dataset.reaction!=='idle')return true;
      const box=canvas.getBoundingClientRect();
      performer?.setTapSide(x-box.left-box.width*.5);
      if(zone==='body'&&activePack&&++studioCadence%3===0){
        const disabled=settings.tapDisabled||[];
        for(let i=0;i<activePack.moves.length;i++){
          const entry=activePack.moves[packCursor++%activePack.moves.length];
          const m=studioPacks?.usablePackMove(entry.move,root.dataset.form,{ordinary:true});
          const calm=settings.tapStyle==='calm';
          if(!m||disabled.includes(m.pose)||(m.id==='tidy'||m.id==='scroll')&&(calm||disabled.includes('tapWave'))||calm&&m.id==='spring')continue;
          if(startStudio(m.id))return true;
        }
      }
      const cue=tapBag.next(zone,{compact:box.height<180,style:settings.tapStyle,disabled:settings.tapDisabled});
      if(cue)clickReaction(cue);
      return true;
    }

    function keyboardZones() {
      if(playbackBlocked()||deskStatus.pass||dragging||pointer)return [];
      const box=canvas.getBoundingClientRect();
      return tapMotion.touchZones(box.width,box.height);
    }

    function keyboardTouch(zone) {
      if(!keyboardZones().includes(zone))return false;
      const box=canvas.getBoundingClientRect();
      const points={
        head:[[.50,.34],[.48,.37],[.55,.36]],
        body:[[.53,.66],[.5,.61],[.54,.74]],
        charm:[[.53,.545],[.56,.53],[.50,.56]],
      };
      for(const [x,y] of points[zone]){
        const atX=box.left+box.width*x,atY=box.top+box.height*y;
        if(hitCanvas(atX,atY)!==zone)continue; // actual rendered alpha, not a synthetic gesture
        const woke=sleep.wake();
        return reactToTap(zone,atX,atY,{woke});
      }
      return false;
    }

    globalThis.__QINGXIAO_PET_RUNTIME__ = Object.freeze({
      zones: keyboardZones,
      touch: keyboardTouch,
    });

    function release(event) {
      if (!pointer || (event && pointer.id !== event.pointerId)) return;
      const released = event?.type === 'pointerup';
      if (released) {
        const dx = event.clientX - pointer.x;
        const dy = event.clientY - pointer.y;
        // Chromium can coalesce every intermediate move of a short flick.
        startDrag(dx, dy, false);
        if (dragging && !desktopShell) moveTo(position(pointer.left + dx, pointer.top + dy));
      }
      const finalPointer = pointer;
      pointer = undefined;
      try {
        if (root.hasPointerCapture(finalPointer.id)) root.releasePointerCapture(finalPointer.id);
      } catch { /* implicit release already happened */ }
      desktopShell?.endDrag(finalPointer.serial, released);
      if (released) consumedClick = { x: event.clientX, y: event.clientY, until: performance.now() + 400 };
      if (dragging) {
        dragging = false;
        if (!desktopShell) {
          if (released) moveTo(position(goal.x, goal.y, true));
          else if (trial) trialPlacement();
          else settlePosition(settings.position);
        }
        if (released) {
          performer?.land(Number.isFinite(event.screenX)?event.screenX-finalPointer.screenX:0);
          clickReaction('land');
          if (!standalone) {
            const finalPosition = { x: Math.round(goal.x), y: Math.round(goal.y) };
            settings.position = finalPosition;
            saveSettings({ position: finalPosition }).then(() => {
              positionFailed = false;
              appearanceError?.(false);
            }, () => {
              if (!active) return;
              positionFailed = true;
              appearanceError?.(true);
            });
          }
        }
        else delete root.dataset.action;
        syncPlayback();
      } else if (released && !finalPointer.warned) {
        reactToTap(finalPointer.zone,event.clientX,event.clientY,{woke:finalPointer.woke});
      }
      if (released && finalPointer.type !== 'touch' && !finalPointer.locked) {
        setDragCursor(hitCanvas(event.clientX, event.clientY) ? 'grab' : '');
      } else {
        clearHoverCursor();
      }
      if (event && event.type !== 'lostpointercapture') consume(event);
    }

    listen(document, 'pointerup', release);
    listen(document, 'pointercancel', release);
    listen(root, 'lostpointercapture', release);
    listen(window, 'blur', () => { release(); clearHoverCursor(); });
    const stopNativeRelease = desktopShell?.onNativeRelease(id => {
      if (pointer?.serial === id) release();
    });
    listen(document, 'visibilitychange', () => { if (document.hidden) release(); });
    listen(document, 'pointerout', event => {
      if (!event.relatedTarget) clearHoverCursor();
    });
    listen(document, 'click', (event) => {
      if (!consumedClick || event.detail === 0 || performance.now() > consumedClick.until) return;
      if (Math.hypot(event.clientX - consumedClick.x, event.clientY - consumedClick.y) < 6) consume(event);
      consumedClick = undefined;
    });
    listen(window, 'resize', () => {
      resizePet(settings.height);
      if(trial){trialPlacement();drawTouchOverlay();}
      else if (placement) settlePosition(settings.position ?? goal);
      void touchControls?.refresh();
      reportDesktopBounds();
    });

    model.internalModel.on('beforeModelUpdate', () => {
      if (reducedMotion.matches || dragging) return;
      const action = root.dataset.action;
      // Head pats use the shared performance rig (synchronized nuzzle and smile).
      if (action !== 'body') return;
      const age = actionElapsed / clickMotion.duration;
      if (age >= 1) return;
      const easing = Math.sin(Math.PI * age);
      const idleTurn = core.getParameterValueById('ParamAngleX');
      core.setParameterValueById('ParamAngleX', idleTurn * (1 - easing) + clickMotion.bodyTurn * easing);
      const idleGaze = core.getParameterValueById('ParamEyeBallX');
      core.setParameterValueById('ParamEyeBallX', idleGaze * (1 - easing) + clickMotion.bodyGaze * easing);
    });
    // Landing deforms only the container for a fraction of a second.
    if (!reducedMotion.matches) root.classList.add('qx-pet-motion');
    listen(reducedMotion, 'change', () => {
      desktopShell?.reduced?.(reducedMotion.matches);
      root.classList.toggle('qx-pet-motion', !reducedMotion.matches);
      if (reducedMotion.matches) {
        clearStudio();
        cancelPreview();
        stopClickReaction();
      }
    });
    function cleanupInteraction() {
      clearHoverCursor();
      clearTouchMark();
      clearStudio();studioObserver?.disconnect();
      clearTimeout(diaryTimeout);diaryNote?.remove();
      app.renderer.off('postrender',notePaint);
      stopNativeRelease?.();
      stopKeyboardTouch?.();
      stopHostDrag?.();
      clearTimeout(hintTimer);
      lockHint?.remove();
      stopProbes?.();
      stopPreferences?.();
      stopDesktopAction?.();
      previewState.disconnect();
      touchCadenceState.disconnect();
      cancelPreview();
      release();
      clearTimeout(actionTimer);
      cancelAnimationFrame(frame);
    }
    return { tick, dispose: cleanupInteraction, setReaction, resumeIdle,keyboardTouch,keyboardZones,
      startStudio,clearStudio,showTouchOverlay,
      studioProof:()=>({move:root.dataset.studioMove||'',draws:studioDraws}),
      lockTrial(value){if(!trial)return false;settings.locked=value===true;return true;},
      edgeTrial(){
        if(!trial||pointer||dragging)return false;
        const box=root.getBoundingClientRect();
        goal=position(innerWidth-box.width-10,box.top);showPosition(goal.x,goal.y);return true;
      },
      trialResize(height){
        if(!trial||!Number.isInteger(height)||height<120||height>400)return false;
        settings.height=height;applyAppearance();drawTouchOverlay();return true;
      },
      cancelTap(clear=true){
        if(clear)clearTouchMark();
        clearStudio();
        stopClickReaction(false);
      },
      held: () => Boolean(pointer) };
  }

  function installSleep(root, model, size) {
    const idleDelay = () => settings.sleepMinutes * 60 * 1000;
    const signal = pending.signal;
    const core = model.internalModel.coreModel;
    let lastActivity = performance.now();
    let sleepTimer;
    let asleep = false;
    let waking = false;
    let elapsed = 0;

    function drawPose() {
      model.update(1);
      app.render();
    }

    function markActivity() {
      lastActivity = performance.now();
      if (!asleep && !sleepTimer && root.dataset.reaction !== 'thinking') schedule();
    }

    function schedule() {
      if (!settings.sleepMinutes || asleep || root.dataset.reaction === 'thinking') return;
      sleepTimer = setTimeout(checkIdle, Math.max(0, idleDelay() - (performance.now() - lastActivity)));
    }

    function checkIdle() {
      sleepTimer = undefined;
      if (!settings.sleepMinutes || root.dataset.reaction === 'thinking') return;
      if (dragging || performance.now() - lastActivity < idleDelay()) {
        if (dragging) lastActivity = performance.now();
        schedule();
        return;
      }
      rest();
    }

    function rest() {
      clearTimeout(sleepTimer);
      sleepTimer = undefined;
      asleep = true;
      elapsed = 0;
      root.dataset.sleeping = 'true';
      syncPlayback();
      drawPose();
    }

    function refreshTimer() {
      clearTimeout(sleepTimer);
      sleepTimer = undefined;
      schedule();
    }

    function wake() {
      const wasAsleep = asleep;
      if (wasAsleep) {
        asleep = false;
        elapsed = 0;
        root.dataset.sleeping = 'false';
        syncPlayback();
        // An idle clip may have been mid-blink when sleep began.
        model.internalModel.motionManager.stopAllMotions();
        waking = true;
        try { drawPose(); }
        finally { waking = false; }
      }
      markActivity();
      return wasAsleep;
    }

    function onReaction() {
      if (root.dataset.reaction === 'thinking' || root.dataset.reaction === 'complete') wake();
      else markActivity();
    }

    root.dataset.sleeping = 'false';
    // Listen before the pet consumes a hit; interaction outside the pet only
    // postpones sleep while it is awake.
    window.addEventListener('pointerdown', markActivity, { capture: true, signal });
    window.addEventListener('keydown', markActivity, { capture: true, signal });
    const reactionState = new MutationObserver(onReaction);
    reactionState.observe(root, { attributes: true, attributeFilter: ['data-reaction'] });
    signal.addEventListener('abort', () => reactionState.disconnect(), { once: true });

    model.internalModel.on('beforeModelUpdate', () => {
      if (!asleep && !waking) return;
      core.setParameterValueById('ParamEyeLOpen', waking ? 1 : 0);
      core.setParameterValueById('ParamEyeROpen', waking ? 1 : 0);
      core.setParameterValueById('ParamAngleX', 0);
      core.setParameterValueById('ParamAngleY', 0);
      core.setParameterValueById('ParamEyeBallX', 0);
      core.setParameterValueById('ParamEyeBallY', 0);
      core.setParameterValueById('ParamQxHairSway', 0);
      core.setParameterValueById('ParamQxRibbonSway', 0);
    });

    function tick(delta) {
      const { height, scale } = size;
      elapsed += delta / 1000;
      const breath = reducedMotion.matches || dragging ? 0 :
        (1 - Math.cos(elapsed * Math.PI * 2 / (asleep ? 5.4 : 3.6))) * (asleep ? 0.0025 : 0.0035);
      model.scale.set(scale, scale * (1 + breath));
      model.position.y = height * (1 - breath) / 2;
      model.update(delta);
    }

    function resetBreath() {
      if (!reducedMotion.matches) return;
      model.scale.set(size.scale);
      model.position.y = size.height / 2;
      drawPose();
    }

    reducedMotion.addEventListener('change', resetBreath, { signal });
    schedule();
    return { wake, rest, refreshTimer, markActivity, tick, dispose: () => clearTimeout(sleepTimer) };
  }

  function installGaze(root, model, sleep) {
    const signal = pending.signal;
    const core = model.internalModel.coreModel;
    let pointer;
    let desktopPointer;
    let cursorEvents;
    let lastPointer;
    let burstUntil = 0;
    let eyeX = 0;
    let eyeY = 0;
    let headX = 0;
    let headY = 0;
    const damper=presence.createGaze();
    const ownsGaze = () => shellVisible
      && !document.hidden && !reducedMotion.matches && !dragging
      && root.dataset.sleeping !== 'true' && !root.dataset.action
      && (!root.dataset.reaction || root.dataset.reaction === 'idle')
      && document.body.dataset.qxFocus !== 'on' && document.body.dataset.qxPaused !== 'true';

    if (desktopShell) {
      let mode = 'off';
      syncDesktopCursor = enabled => {
        const next = enabled && root.dataset.sleeping !== 'true' ? settings.gazeMode : 'off';
        if (mode === next) return;
        mode = next;
        if (mode === 'off') desktopPointer = undefined;
        desktopShell.track(mode);
      };
      const unsubscribe = desktopShell.onCursor(sample => {
        if (mode === 'off') return;
        if (sample && desktopPointer) sleep.markActivity();
        desktopPointer = sample ?? undefined;
      });
      signal.addEventListener('abort', unsubscribe, { once: true });
    } else if (location.protocol === 'dsh-app:' && !document.body.hasAttribute('data-qx-pet-standalone')) {
      function stopCursor() {
        cursorEvents?.close();
        cursorEvents = undefined;
        desktopPointer = undefined;
      }
      syncDesktopCursor = enabled => {
        if (!enabled || root.dataset.sleeping === 'true') return stopCursor();
        if (cursorEvents) return;
        cursorEvents = new EventSource(`${base}/cursor`);
        cursorEvents.onmessage = ({ data }) => { desktopPointer = JSON.parse(data) ?? undefined; };
        cursorEvents.onerror = () => { desktopPointer = undefined; };
      };
      signal.addEventListener('abort', stopCursor, { once: true });
    }

    document.addEventListener('pointermove', (event) => {
      if (event.isPrimary && event.pointerType !== 'touch') pointer = { x: event.clientX, y: event.clientY };
    }, { capture: true, passive: true, signal });
    document.addEventListener('pointerout', (event) => {
      if (!event.relatedTarget && event.pointerType !== 'touch') pointer = undefined;
    }, { capture: true, passive: true, signal });
    window.addEventListener('blur', () => { pointer = undefined; }, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pointer = undefined;
    }, { signal });

    model.internalModel.on('beforeModelUpdate', () => {
      if (!ownsGaze()) return;
      const hasVariantIdle = root.dataset.form !== 'base';
      const eyeStrength = Math.hypot(eyeX, eyeY);
      if (eyeStrength >= 0.001) {
        const idle = hasVariantIdle ? Math.max(0, 1 - eyeStrength * 4) : 0;
        core.setParameterValueById('ParamEyeBallX', 0.60 * eyeX + idle * core.getParameterValueById('ParamEyeBallX'));
        core.setParameterValueById('ParamEyeBallY', 0.48 * eyeY);
      }
      const headStrength = Math.hypot(headX, headY);
      if (headStrength >= 0.001) {
        const idle = hasVariantIdle ? Math.max(0, 1 - headStrength * 4) : 0;
        core.setParameterValueById('ParamAngleX', 13 * headX + idle * core.getParameterValueById('ParamAngleX'));
        core.setParameterValueById('ParamAngleY', 13 * headY + idle * core.getParameterValueById('ParamAngleY'));
      }
    });

    function setBurst(enabled) {
      if (gazeBurst === enabled) return;
      gazeBurst = enabled;
      syncPlayback();
    }

    return (delta) => {
      const native = settings.gazeMode === 'screen' ? desktopPointer : undefined;
      const tracking=settings.gazeMode!=='off'&&(settings.eyeFollow>0||settings.headFollow>0);
      const currentPointer = tracking ? (desktopShell ? desktopPointer : pointer ?? native) : undefined;
      if (!ownsGaze()) {
        damper.reset();
        eyeX = eyeY = headX = headY = 0;
        lastPointer = currentPointer;
        burstUntil = 0;
        setBurst(false);
        return;
      }
      let x = 0;
      let y = 0;
      const now = performance.now();
      if (currentPointer) {
        const box = app.view.getBoundingClientRect();
        const px = desktopShell ? currentPointer.x : pointer ? pointer.x : native[0] / devicePixelRatio;
        const py = desktopShell ? currentPointer.y : pointer ? pointer.y : native[1] / devicePixelRatio;
        const dx = (px - box.left - box.width * 0.54) / 155;
        const dy = (box.top + box.height * 0.38 - py) / 130;
        // Limit the range of motion while preserving the direction to far-away targets.
        const strength = Math.max(1, Math.hypot(dx, dy));
        x = dx / strength;
        y = dy / strength;
      }
      if (currentPointer && currentPointer !== lastPointer) burstUntil = now + 125;
      lastPointer = currentPointer;
      setBurst(Boolean(currentPointer) && now < burstUntil);
      ({ eyeX,eyeY,headX,headY }=damper.step({
        x,y,eyes:settings.eyeFollow/100,head:settings.headFollow/100,dt:delta,active:!!currentPointer,
      }));
    };
  }

  function installSecondaryMotion(root, model) {
    const core = model.internalModel.coreModel;
    const ids = Array.from(core._model?.parameters?.ids ?? []);
    const lateralMark = '3a6c61746572616c3a';
    const verticalMark = '3a766572746963616c3a';
    const definitions = [
      { group: 'QxHairFront', lateral: 0.050, vertical: 0.020, phase: 0.0 },
      { group: 'QxHairSides', lateral: 0.040, vertical: 0.016, phase: 0.8 },
      { group: 'QxHairBack', lateral: 0.055, vertical: 0.024, phase: 1.5 },
      { group: 'QxSkirt', lateral: 0.024, vertical: 0.010, phase: 2.6 },
      { group: 'QxTrain', lateral: 0.028, vertical: 0.012, phase: 3.2 },
    ].map(definition => ({
      ...definition,
      lateralIds: ids
        .filter(id => id.startsWith(`modifier:${definition.group}:`) && id.includes(lateralMark))
        .sort(),
      verticalIds: ids
        .filter(id => id.startsWith(`modifier:${definition.group}:`) && id.includes(verticalMark))
        .sort(),
    })).filter(definition => definition.lateralIds.length || definition.verticalIds.length);

    if (!definitions.length) return { tick() {}, dispose() {} };

    const weights = [0.35, 0.65, 1];
    let lateral = 0;
    let vertical = 0;
    let lateralVelocity = 0;
    let verticalVelocity = 0;
    let elapsed = 0;

    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

    model.internalModel.on('beforeModelUpdate', () => {
      for (const definition of definitions) {
        const groupLateral = lateral * definition.lateral;
        const groupVertical = vertical * definition.vertical;
        definition.lateralIds.forEach((id, index) => {
          core.setParameterValueById(id, groupLateral * weights[Math.min(index, weights.length - 1)]);
        });
        definition.verticalIds.forEach((id, index) => {
          core.setParameterValueById(id, groupVertical * weights[Math.min(index, weights.length - 1)]);
        });
      }
    });

    function tick(delta) {
      const dt = Math.min(0.05, Math.max(0.001, delta / 1000));
      elapsed += dt;
      const targetLateral = reducedMotion.matches || document.hidden
        || root.dataset.sleeping === 'true' || Boolean(root.dataset.action)
        ? 0
        : clamp(
          (core.getParameterValueById('ParamAngleX') / 13) * 0.52
            + Math.sin(elapsed * 0.72) * 0.14
            + Math.sin(elapsed * 0.23 + 0.6) * 0.06,
          -0.72,
          0.72
        );
      const targetVertical = reducedMotion.matches || document.hidden
        || root.dataset.sleeping === 'true' || Boolean(root.dataset.action)
        ? 0
        : clamp(
          (core.getParameterValueById('ParamAngleY') / 13) * 0.38
            + Math.sin(elapsed * 1.05 + 0.9) * 0.10,
          -0.55,
          0.55
        );

      const stiffness = 34;
      const damping = 9;
      lateralVelocity += (targetLateral - lateral) * stiffness * dt;
      verticalVelocity += (targetVertical - vertical) * stiffness * dt;
      lateralVelocity *= Math.exp(-damping * dt);
      verticalVelocity *= Math.exp(-damping * dt);
      lateral = clamp(lateral + lateralVelocity * dt, -1, 1);
      vertical = clamp(vertical + verticalVelocity * dt, -1, 1);
    }

    return { tick, dispose() {} };
  }

  async function mount() {
    if (!active) return;
    const root = document.createElement('aside');
    const status = document.createElement('p');
    const standalone = document.body.hasAttribute('data-qx-pet-standalone');
    if (standalone) {
      const colorScheme = matchMedia('(prefers-color-scheme: dark)');
      const syncScheme = () => document.body.toggleAttribute('data-ds-dark-theme', colorScheme.matches);
      syncScheme();
      colorScheme.addEventListener('change', syncScheme, { signal: pending.signal });
    }
    root.dataset.qxPetOwner = 'qingxiao-pet';
    root.dataset.skinChrome = 'qingxiao-pet';
    root.dataset.renderState = 'loading';
    root.setAttribute('aria-label', '清宵桌宠');
    status.textContent = '正在载入桌宠';
    const bubble = document.createElement('p');
    bubble.className = 'qx-pet-dialogue';
    bubble.hidden = true;
    bubble.setAttribute('role', 'status');
    root.append(status, bubble);
    nodes.add(root);
    document.body.append(root);
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = `${base}/assets/pet.css`;
    nodes.add(style);
    document.head.append(style);

    if (!desktopShell&&!trial) {
      events = new EventSource(`${base}/events`);
      events.addEventListener('dispose', dispose);
      events.addEventListener('ready', () => clearTimeout(reconnectCheck));
      events.addEventListener('settings', event => {
        try { applyExternalSettings?.(JSON.parse(event.data)); } catch { /* ignore malformed update */ }
      });
      events.addEventListener('motion-pack', event => {
        try { consumeMotionPack(JSON.parse(event.data)); } catch { /* ignore malformed update */ }
      });
      events.addEventListener('open-settings', event => {
        let target = 'appearance';
        try { target = JSON.parse(event.data)?.target || target; } catch {}
        if (!globalThis.__QINGXIAO_DESKTOP_WINDOW__) {
          if (!document.querySelector('.qx-pet-modal')) {
            const visiblePet = !root.hidden && root.getClientRects().length > 0 ? root : undefined;
            const returnAnchor = visiblePet || document.querySelector("[data-skin-chrome='palette-toggle']");
            returnAnchor?.focus({ preventScroll: true });
            window.focus();
          }
          rememberSettingsTarget(target);
          window.dispatchEvent(new Event('qingxiao-pet:open-settings'));
        }
      });
      events.addEventListener('reaction', event => {
        try {
          const next = JSON.parse(event.data)?.state;
          if (!['idle', 'thinking', 'complete'].includes(next)) return;
          window[reactionKey] = next;
          window.dispatchEvent(new Event(reactionEvent));
        } catch { /* ignore malformed reaction */ }
      });
      events.addEventListener('quiet-override', event => {
        try {
          const until = Number(JSON.parse(event.data)?.until);
          if (Number.isFinite(until) && until >= 0) {
            bypassQuietUntil = until;
            refreshQuiet?.();
          }
        } catch { /* ignore malformed quiet override */ }
      });
      events.addEventListener('touch-zone', event => {
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        let ok = false;
        try {
          ok = typeof interaction?.keyboardTouch === 'function'
            && interaction.keyboardTouch(data.zone) === true;
        } catch { ok = false; }
        void fetch(`${base}/touch-result`, {
          method: 'POST',
          signal: pending.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: data.id, ok }),
        }).catch(() => {});
        scheduleDesktopStateReport();
      });
      events.onerror = () => {
        clearTimeout(reconnectCheck);
        reconnectCheck = setTimeout(async () => {
          try {
            const health = await fetch(`${base}/health`, { signal: pending.signal });
            if ([400, 404, 410].includes(health.status) || (health.ok && !health.headers.get('content-type')?.includes('application/json'))) dispose();
          } catch { /* EventSource reconnects after a transient interruption. */ }
        }, 800);
      };
    }

    try {
      if(trial){
        const { parseTrial }=await import('/qx-pet/trial-state.js');
        settings = {...parseTrial(new URL(location.href).searchParams),
          enabled:true,corner:'br',position:null,locked:false,gazeMode:'off',eyeFollow:0,headFollow:0,
          agentReactions:false,sleepMinutes:0,animationMode:guest?'low':'balanced',quietUntil:0,quietOnFocus:false};
      }else{
        const response = await fetch(`${base}/settings`, { signal: pending.signal });
        if (!response.ok) throw new Error('读取桌宠设置失败');
        settings = await response.json();
        if (!trial && Object.hasOwn(settings, 'motionPack')) consumeMotionPack(settings.motionPack);
      }
      if (!active) return;
      if (!trial && !globalThis.__QINGXIAO_DESKTOP_WINDOW__ && settings.displayMode === 'desktop') {
        root.hidden = true;
      }
      if (!settings.enabled && !standalone) {
        root.hidden = true;
        root.dataset.renderState = 'disabled';
        return;
      }
      if (settings.hidden && !standalone) {
        root.dataset.renderState = 'hidden';
        root.classList.add('qx-pet-hidden');
        status.hidden = true;
        status.setAttribute('role', 'status');
        const reveal = document.createElement('button');
        reveal.type = 'button';
        reveal.className = 'qx-pet-reveal';
        reveal.textContent = '显示桌宠';
        root.append(reveal);
        reveal.addEventListener('click', async () => {
          reveal.disabled = true;
          status.hidden = true;
          try {
            await saveSettings({ hidden: false });
          } catch {
            if (!active) return;
            status.textContent = '显示失败，请重试。';
            status.hidden = false;
            reveal.disabled = false;
            reveal.focus({ preventScroll: true });
            return;
          }
          if (!active) return;
          dispose();
          void mountPet();
        }, { signal: pending.signal });
        if (focusReveal) reveal.focus({ preventScroll: true });
        return;
      }
      root.dataset.corner = settings.corner;
      root.dataset.form = Object.hasOwn(forms, settings.form) ? settings.form : 'base';
      const [formModel, formTitle] = forms[root.dataset.form];
      const selector = standalone && document.querySelector('#qx-pet-form');
      if (selector) {
        selectUi.prepare(selector, selector.closest('.qx-form-picker'));
        selector.value = root.dataset.form;
        selector.disabled = false;
        selector.addEventListener('change', async () => {
          selector.disabled = true;
          const error = document.querySelector('#qx-form-error');
          error.hidden = true;
          try {
            await saveSettings({ form: selector.value });
            location.reload();
          } catch {
            if (!active) return;
            selector.value = root.dataset.form;
            selector.disabled = false;
            error.hidden = false;
          }
        }, { signal: pending.signal });
      }

      if (!globalThis.PIXI) await loadScript('pixi-6.5.10.min.js');
      if (!globalThis.Live2DCubismCore) await loadScript('live2dcubismcore.min.js');
      if (!globalThis.PIXI?.live2d) await loadScript('pixi-live2d-display-0.4.0.min.js');
      if (!active) return;

      const { PIXI } = globalThis;
      const studio = await import(`${base}/assets/motion-studio.js`);
      presence = await import(`${base}/assets/presence.js`);
      tapMotion = await import(`${base}/assets/tap-response.js`);
      studioTools=await import(`${base}/assets/studio-tools.js`);
      if(!trial){
        studioPacks=await import(`${base}/assets/studio-packs.js`);
        consumeMotionPack(motionPackValue);
      }
      if(!trial){
        const {localPluck}=await import(`${base}/assets/local-pluck.js`);
        touchSound=localPluck();
      }
      if(!standalone){
        ({createTouchControl:buildTouchControl}=await import(`${base}/assets/touch-control.js`));
        const deskClockModule=await import(`${base}/assets/desk-clock.js`);
        companionClock=deskClockModule.createDeskClock({change(key,now,old,reason){
          if(key!=='companion')return;
          deskStatus={pass:false,companion:now?.until??0,notice:now?{id:now.id}:
            reason==='expiry'?{id:old.id,end:true}:undefined};
          refreshQuiet();
          showCompanion?.(deskStatus);
          refreshCompanionButton?.();
        }});
        window.addEventListener('pageshow',()=>companionClock.tick(),{signal:pending.signal});
        document.addEventListener('visibilitychange',()=>{if(!document.hidden)companionClock.tick();},{signal:pending.signal});
      }
      schedule = await import(`${base}/assets/quiet-schedule.js`);
      previewDurations = studio.durations;
      const model = await PIXI.live2d.Live2DModel.from(`${base}/assets/model/${formModel}.model3.json`, {
        autoInteract: false, autoUpdate: false, motionPreload: 'ALL',
      });
      if (!active) {
        model.destroy({ children: true, texture: true, baseTexture: true });
        return;
      }
      studio.harmonizeEyelids(model);
      // Default breathing is supplied by the Idle motion. The SDK's natural
      // movement also adds head rotation, which creates unwanted sway.
      model.internalModel.breath?.setParameters([]);
      const ratio = model.internalModel.width / model.internalModel.height;
      const size = {};
      app = new PIXI.Application({ width: 1, height: 1, transparent: true, antialias: true, autoStart: false,
        resolution: Math.min(devicePixelRatio, 2), autoDensity: true, preserveDrawingBuffer: Boolean(desktopShell||trial) });
      let viewPerf;
      if(trial){
        let start=0,count=0;
        const samples=[];
        app.renderer.on('prerender',()=>{start=performance.now();});
        app.renderer.on('postrender',()=>{
          const now=performance.now();samples.push([now,now-start]);count++;
          if(samples.length>72)samples.shift();
        });
        viewPerf=()=>{
          const recent=samples.filter(x=>x[0]>performance.now()-2350);
          const costs=recent.map(x=>x[1]).sort((a,b)=>a-b),span=recent.at(-1)?.[0]-recent[0]?.[0];
          return {draws:recent.length,total:count,ms95:costs[Math.floor(costs.length*.95)]??0,fps:span>0?(recent.length-1)*1000/span:0,
            activeCadence:app.ticker.maxFPS,hidden:!trialVisible||document.hidden};
        };
      }
      model.anchor.set(0.5);
      app.stage.addChild(model);
      root.prepend(app.view);
      function resizePet(requestedHeight) {
        const height = Math.max(1, Math.floor(Math.min(requestedHeight, innerHeight - 24, (innerWidth - 24) / ratio)));
        if (height === size.height) return;
        interaction?.cancelTap?.();
        const width = Math.max(1, Math.round(height * ratio));
        size.height = height;
        size.scale = Math.min(width / model.internalModel.width, height / model.internalModel.height);
        app.renderer.resize(width, height);
        model.scale.set(size.scale);
        model.position.set(width / 2, height / 2);
        app.render();
      }
      resizePet(settings.height);
      app.view.addEventListener('webglcontextlost', event => {
        if (!desktopShell) return;
        event.preventDefault();
        app.stop();
        desktopShell.renderFailure('graphics');
      }, { signal: pending.signal, once:true });
      root.dataset.renderState = 'ready';
      status.hidden = !standalone || Boolean(desktopShell||trial);
      status.textContent = `桌宠 · ${formTitle}`;

      if (!standalone) {
        const reactions=presence.createFeedbackClock();
        function setReaction(state, style='') {
          if (root.dataset.reaction === state) return;
          root.dataset.reaction = state;
          if(style)root.dataset.feedback=style;
          else delete root.dataset.feedback;
          bubble.textContent = reactionLines[state] ?? '';
          bubble.hidden = state === 'idle';
          void interaction?.setReaction(state);
        }
        syncReaction = (allowCompletion = true) => {
          const state = window[reactionKey] ?? 'idle';
          const feedback = feedbackOptions.find(option => option.state === state);
          const enabled=!!(feedback&&settings.agentReactions&&settings[feedback.key]&&!isQuiet());
          const plan=reactions.observe(state,{show:enabled&&(allowCompletion||state!=='complete')});
          if(plan) setReaction(plan.state,plan.style);
          else if(state!=='complete'||!enabled||allowCompletion===false||root.dataset.reaction!=='complete')setReaction('idle');
        };
        window.addEventListener(reactionEvent, syncReaction);
        syncReaction(false);
      }

      const sleep = installSleep(root, model, size);
      interaction = installInteraction(root, model, sleep, standalone, resizePet);
      if (root.dataset.reaction && root.dataset.reaction !== 'idle') {
        void interaction.setReaction(root.dataset.reaction);
      }
      const gaze = installGaze(root, model, sleep);
      secondaryMotion = installSecondaryMotion(root, model);
      performer = studio.installPerformance({
        app, model, root, settings, isQuiet,
        reduced: () => reducedMotion.matches,
        paused: () => !active || !shellVisible || document.hidden || dragging ||
          document.body.dataset.qxFocus === 'on' || document.body.dataset.qxPaused === 'true',
        occupied: () => interaction.held() || gazeBurst || root.dataset.recording==='true',
        tapFrame: desktopShell?.tapShape,
      });
      pending.signal.addEventListener('abort', () => performer.dispose(), { once: true });
      if (desktopShell) {
        const stops=[desktopShell.onMotionPack?.(consumeMotionPack),desktopShell.onDeskServices?.(value=>{
          deskStatus={pass:value?.pass===true,companion:Number(value?.companion)||0,notice:value?.notice};
          if(deskStatus.pass)interaction.cancelTap();
          refreshQuiet();
          showCompanion?.(deskStatus);
        }),desktopShell.onPower?.(on=>{
          onBattery=on===true;syncPlayback();
        }),desktopShell.onQuietOverride?.(until=>{
          if(Number.isFinite(until) && until>=0)bypassQuietUntil=until;
          refreshQuiet();
        })];
        for(const stop of stops)if(stop)pending.signal.addEventListener('abort',stop,{once:true});
        const stopVisibility = desktopShell.onVisibility(visible => {
          shellVisible = visible;
          syncPlayback();
          refreshQuiet();
          if(shellVisible)showCompanion?.(deskStatus);
        });
        pending.signal.addEventListener('abort', stopVisibility, { once: true });
      }
      app.ticker.add(() => {
        const delta = Math.min(app.ticker.deltaMS, 80);
        interaction.tick(delta,app.ticker.elapsedMS);
        gaze(delta);
        secondaryMotion.tick(delta);
        sleep.tick(delta);
      });
      disposeInteraction = () => { sleep.dispose(); interaction.dispose(); };
      observer = new MutationObserver(records => {
        syncPlayback();
        if (records.some(record => record.attributeName === 'data-qx-focus')) refreshQuiet();
      });
      observer.observe(document.body, { attributes: true, attributeFilter: ['data-qx-focus', 'data-qx-perf', 'data-qx-paused'] });
      document.addEventListener('visibilitychange', syncPlayback);
      document.addEventListener('visibilitychange', refreshQuiet, { signal: pending.signal });
      reducedMotion.addEventListener('change', syncPlayback);
      syncPlayback();
      refreshQuiet();
      reportDesktopBounds();
      if (globalThis.__QINGXIAO_DESKTOP_WINDOW__ && !desktopStateClock) {
        desktopStateClock = setInterval(scheduleDesktopStateReport, 8000);
      }
      if(trial){
        window.qingxiaoTrial=Object.freeze({
          resize:interaction.trialResize,
          touch:interaction.keyboardTouch,
          zones:interaction.keyboardZones,
          rest:()=>{ if(!dragging&&!interaction.held())sleep.rest(); },
          act:interaction.startStudio,studioProof:interaction.studioProof,stop:interaction.clearStudio,edge:interaction.edgeTrial,
          overlay:interaction.showTouchOverlay,lock:interaction.lockTrial,
          capture:()=>app.view.toDataURL('image/png'),
          perf:viewPerf,
          visibility:visible=>{trialVisible=visible===true;syncPlayback();},
          recording:active=>{if(active)root.dataset.recording='true';else delete root.dataset.recording;},
          get active(){return root.dataset.action||'';},
          wake:sleep.wake,
          get form(){return root.dataset.form;},
          get sleeping(){return root.dataset.sleeping==='true';},
          get height(){return size.height;},
        });
        pending.signal.addEventListener('abort',()=>{delete window.qingxiaoTrial;},{once:true});
        window.addEventListener('keydown',event=>{
          if(event.key==='Escape'&&!event.repeat&&!event.defaultPrevented&&!event.isComposing){
            event.preventDefault();
            window.frameElement?.dispatchEvent(new Event('qx-trial-escape'));
          }
        },{signal:pending.signal});
        window.frameElement?.dispatchEvent(new Event('qx-trial-ready'));
      }
    } catch (error) {
      if (!active) return;
      root.dataset.renderState = 'error';
      if(trial)window.frameElement?.dispatchEvent(new Event('qx-trial-error'));
      status.textContent = '桌宠加载失败';
      desktopShell?.renderFailure?.('model');
      console.error('[清宵桌宠]', error);
    }
  }

  if (document.body) void mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true, signal: pending.signal });
})();
