const enhanced = new WeakMap();
const placeholders = Object.freeze({
  'position-display': '暂无显示器',
  'album-list': '暂无定格或短片',
  'pack-library': '暂无已保存动作包',
  'avoid-screen': '暂无可用显示器',
});
let popup;
let openState;
let observer;
let uid = 0;
let typeBuffer = '';
let typeTimer;
const pointerActivation = new WeakMap();
const valueDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
const indexDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');

function optionLabel(option) {
  return String(option?.label || option?.textContent || '').replace(/\s+/g, ' ').trim();
}

function emptyText(select) {
  return select.dataset.placeholder || placeholders[select.id] || '暂无可选项';
}

function accessibleLabel(select) {
  const explicit = select.getAttribute('aria-label')?.trim();
  if (explicit) return explicit;
  for (const label of select.labels ? [...select.labels] : []) {
    const copy = label.cloneNode(true);
    for (const hidden of copy.querySelectorAll('select, option, .qx-select-display, [aria-hidden="true"]')) {
      hidden.remove();
    }
    const text = copy.textContent.replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return select.title?.trim() || '选项';
}

function selectedText(select) {
  if (!select.options.length) return emptyText(select);
  const option = select.options[select.selectedIndex] || select.options[0];
  return optionLabel(option) || emptyText(select);
}

function ensurePopup() {
  if (popup?.isConnected) return popup;
  popup = document.createElement('div');
  popup.className = 'qx-select-popup';
  popup.id = `qx-select-popup-${++uid}`;
  popup.setAttribute('role', 'listbox');
  popup.hidden = true;
  document.body.append(popup);
  popup.addEventListener('pointerdown', event => event.preventDefault());
  popup.addEventListener('pointerup', event => {
    const item = event.target.closest?.('.qx-select-option');
    if (!item || !openState || item.getAttribute('aria-disabled') === 'true') return;
    choose(Number(item.dataset.index));
  });
  popup.addEventListener('click', event => {
    const item = event.target.closest?.('.qx-select-option');
    if (!item || !openState || item.getAttribute('aria-disabled') === 'true') return;
    choose(Number(item.dataset.index));
  });
  return popup;
}

function syncSelect(select) {
  const record = enhanced.get(select);
  if (!record) return;
  const text = selectedText(select);
  const empty = !select.options.length;
  record.value.textContent = text;
  record.value.title = text;
  record.wrapper.dataset.disabled = String(select.disabled);
  record.wrapper.dataset.empty = String(empty);
  record.wrapper.dataset.value = select.value;
  record.wrapper.dataset.hasValue = String(!empty && select.selectedIndex >= 0);
  record.wrapper.classList.toggle('qx-select-placeholder', empty || !String(select.value));
  select.setAttribute('aria-expanded', String(openState?.select === select));
  if (select.disabled && openState?.select === select) closeSelect(false);
  if (openState?.select === select) rebuildPopup();
}

function queueSync(select) {
  queueMicrotask(() => syncSelect(select));
}

function closeSelect(restoreFocus = true) {
  if (!openState) return;
  const { select, wrapper } = openState;
  openState = undefined;
  wrapper?.removeAttribute('data-open');
  select?.setAttribute('aria-expanded', 'false');
  select?.removeAttribute('aria-activedescendant');
  if (popup) {
    popup.hidden = true;
    popup.replaceChildren();
  }
  typeBuffer = '';
  clearTimeout(typeTimer);
  if (restoreFocus && select?.isConnected && !select.disabled) {
    select.focus({ preventScroll: true });
  }
}

function positionPopup() {
  if (!openState) return;
  const { wrapper, select } = openState;
  const rect = wrapper.getBoundingClientRect();
  if (!select.isConnected || !rect.width || !rect.height || !select.getClientRects().length) {
    closeSelect(false);
    return;
  }
  const viewportWidth = document.documentElement.clientWidth || innerWidth;
  const viewportHeight = document.documentElement.clientHeight || innerHeight;
  const margin = 8;
  const gap = 6;
  const width = Math.min(viewportWidth - margin * 2, Math.max(rect.width, 196));
  const left = Math.max(margin, Math.min(viewportWidth - margin - width, rect.right - width));
  popup.style.width = `${width}px`;
  popup.style.left = `${left}px`;
  popup.style.maxHeight = 'none';
  popup.style.visibility = 'hidden';
  popup.hidden = false;
  const naturalHeight = popup.scrollHeight;
  const below = viewportHeight - rect.bottom - margin - gap;
  const above = rect.top - margin - gap;
  const openUp = below < Math.min(naturalHeight, 190) && above > below;
  const room = Math.max(0, openUp ? above : below);
  const maxHeight = Math.max(24, Math.min(320, room));
  popup.style.maxHeight = `${maxHeight}px`;
  const height = Math.min(popup.scrollHeight, maxHeight);
  let top = openUp ? rect.top - gap - height : rect.bottom + gap;
  top = Math.max(margin, Math.min(viewportHeight - margin - height, top));
  popup.style.top = `${top}px`;
  popup.dataset.placement = openUp ? 'top' : 'bottom';
  popup.style.visibility = '';
}

function optionElements() {
  if (!openState) return [];
  return [...popup.querySelectorAll('.qx-select-option')];
}

function setActive(index, { scroll = true } = {}) {
  if (!openState) return;
  const items = optionElements();
  if (!items.length) {
    openState.activeIndex = -1;
    openState.select.removeAttribute('aria-activedescendant');
    return;
  }
  let next = index;
  if (next < 0) next = items.length - 1;
  if (next >= items.length) next = 0;
  let attempts = 0;
  while (items[next]?.getAttribute('aria-disabled') === 'true' && attempts < items.length) {
    next = (next + 1) % items.length;
    attempts++;
  }
  if (!items[next] || items[next].getAttribute('aria-disabled') === 'true') {
    for (const item of items) item.classList.remove('is-active');
    openState.activeIndex = -1;
    openState.select.removeAttribute('aria-activedescendant');
    return;
  }
  openState.activeIndex = next;
  for (let i = 0; i < items.length; i++) {
    const active = i === next;
    items[i].classList.toggle('is-active', active);
    items[i].setAttribute('aria-selected', String(i === openState.selectedIndex));
  }
  const activeItem = items[next];
  openState.select.setAttribute('aria-activedescendant', activeItem.id);
  if (scroll) activeItem.scrollIntoView({ block: 'nearest' });
}

function rebuildPopup() {
  if (!openState) return;
  const { select } = openState;
  ensurePopup();
  popup.replaceChildren();
  select.setAttribute('aria-controls', popup.id);
  popup.setAttribute('aria-label', accessibleLabel(select));
  const entries = [...select.options];
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'qx-select-empty';
    empty.setAttribute('role', 'status');
    empty.textContent = emptyText(select);
    popup.append(empty);
    openState.activeIndex = -1;
    openState.selectedIndex = -1;
    select.removeAttribute('aria-activedescendant');
    positionPopup();
    return;
  }
  openState.selectedIndex = select.selectedIndex;
  entries.forEach((option, index) => {
    const item = document.createElement('div');
    item.className = 'qx-select-option';
    item.id = `${popup.id}-option-${index}`;
    item.dataset.index = String(index);
    item.dataset.value = option.value;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(index === select.selectedIndex));
    item.setAttribute('aria-disabled', String(option.disabled));
    const label = document.createElement('span');
    label.className = 'qx-select-option-label';
    label.textContent = optionLabel(option) || '—';
    item.append(label);
    if (index === select.selectedIndex) {
      const mark = document.createElement('span');
      mark.className = 'qx-select-option-mark';
      mark.setAttribute('aria-hidden', 'true');
      item.append(mark);
    }
    popup.append(item);
  });
  let initial = select.selectedIndex;
  if (initial < 0 || entries[initial]?.disabled) {
    initial = entries.findIndex(option => !option.disabled);
  }
  positionPopup();
  setActive(initial);
}

function openSelect(select) {
  if (!select || select.disabled || select.multiple || !select.isConnected) return;
  if (openState?.select === select) return;
  if (openState) closeSelect(false);
  const record = enhanced.get(select);
  if (!record) return;
  const rect = record.wrapper.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  ensurePopup();
  openState = { select, wrapper: record.wrapper, activeIndex: -1, selectedIndex: select.selectedIndex };
  record.wrapper.dataset.open = 'true';
  select.setAttribute('aria-expanded', 'true');
  rebuildPopup();
}

function choose(index) {
  if (!openState) return;
  const option = openState.select.options[index];
  if (!option || option.disabled) return;
  const select = openState.select;
  const changed = select.selectedIndex !== index;
  closeSelect(false);
  if (changed) {
    select.selectedIndex = index;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  select.focus({ preventScroll: true });
  syncSelect(select);
}

function handleOpenKey(event) {
  if (!openState || event.isComposing || event.altKey && !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  const items = optionElements();
  const enabled = items.map((item, index) => item.getAttribute('aria-disabled') === 'true' ? -1 : index).filter(index => index >= 0);
  const current = openState.activeIndex;
  if (!enabled.length) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSelect(true);
    } else if (event.key === 'Tab') {
      closeSelect(false);
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    }
    return;
  }
  const position = Math.max(0, enabled.indexOf(current));
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault(); event.stopPropagation(); setActive(enabled[(position + 1) % enabled.length] ?? -1); return;
    case 'ArrowUp':
      event.preventDefault(); event.stopPropagation(); setActive(enabled[(position - 1 + enabled.length) % enabled.length] ?? -1); return;
    case 'Home':
      event.preventDefault(); event.stopPropagation(); setActive(enabled[0] ?? -1); return;
    case 'End':
      event.preventDefault(); event.stopPropagation(); setActive(enabled[enabled.length - 1] ?? -1); return;
    case 'PageDown':
      event.preventDefault(); event.stopPropagation(); setActive(enabled[Math.min(enabled.length - 1, position + 5)] ?? -1); return;
    case 'PageUp':
      event.preventDefault(); event.stopPropagation(); setActive(enabled[Math.max(0, position - 5)] ?? -1); return;
    case 'Enter':
    case ' ':
      event.preventDefault(); event.stopPropagation();
      if (openState.activeIndex >= 0) choose(openState.activeIndex);
      return;
    case 'Escape':
      event.preventDefault(); event.stopPropagation(); closeSelect(true); return;
    case 'Tab':
      closeSelect(false); return;
  }
  if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
    clearTimeout(typeTimer);
    typeBuffer += event.key.toLocaleLowerCase();
    typeTimer = setTimeout(() => { typeBuffer = ''; }, 650);
    const start = current < 0 ? 0 : current + 1;
    for (let offset = 0; offset < items.length; offset++) {
      const index = (start + offset) % items.length;
      if (items[index].getAttribute('aria-disabled') === 'true') continue;
      if (items[index].textContent.trim().toLocaleLowerCase().startsWith(typeBuffer)) {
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
    openSelect(event.currentTarget);
    return;
  }
  if (event.key === 'Escape' && openState) handleOpenKey(event);
}

function selectKeydown(event) {
  if (openState?.select === event.currentTarget) handleOpenKey(event);
  else {
    if (event.altKey && event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    handleClosedKey(event);
  if (!openState && event.key === 'F4') {
    event.preventDefault();
    event.stopPropagation();
    openSelect(event.currentTarget);
    return;
  }
    if (!openState && event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
      openSelect(event.currentTarget);
      if (openState) handleOpenKey(event);
    }
  }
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
        syncSelect(this);
      },
    });
  } catch {}
}

function enhance(select) {
  if (!(select instanceof HTMLSelectElement) || select.multiple || enhanced.has(select)) return;
  for (const legacy of [...select.children]) {
    if (legacy.tagName === 'BUTTON') legacy.remove();
  }
  const wrapper = document.createElement('span');
  wrapper.className = 'qx-select';
  wrapper.dataset.qxSelect = '';
  const display = document.createElement('span');
  display.className = 'qx-select-display';
  display.setAttribute('aria-hidden', 'true');
  const value = document.createElement('span');
  value.className = 'qx-select-value';
  const chevron = document.createElement('span');
  chevron.className = 'qx-select-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  display.append(value, chevron);
  select.parentNode.insertBefore(wrapper, select);
  wrapper.append(select, display);
  select.classList.add('qx-select-native');
  select.setAttribute('aria-haspopup', 'listbox');
  select.setAttribute('aria-expanded', 'false');
  const record = { select, wrapper, display, value };
  enhanced.set(select, record);
  patchAccessor(select, 'value', valueDescriptor);
  patchAccessor(select, 'selectedIndex', indexDescriptor);
  const sync = () => queueSync(select);
  select.addEventListener('change', sync);
  select.addEventListener('input', sync);
  select.addEventListener('focus', sync);
  select.addEventListener('pointerenter', sync);
  select.addEventListener('pointerdown', event => {
    event.preventDefault();
    event.stopPropagation();
    select.focus({ preventScroll: true });
    pointerActivation.set(select, performance.now());
    if (openState?.select === select) closeSelect(true);
    else openSelect(select);
  });
  select.addEventListener('mousedown', event => event.preventDefault());
  select.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    if (performance.now() - (pointerActivation.get(select) || 0) < 700) return;
    if (openState?.select === select) closeSelect(true);
    else openSelect(select);
  });
  select.addEventListener('keydown', selectKeydown);
  select.addEventListener('blur', () => {
    setTimeout(() => {
      if (openState?.select === select && document.activeElement !== select) closeSelect(false);
    }, 0);
  });
  const mutations = new MutationObserver(sync);
  mutations.observe(select, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['disabled', 'label', 'selected'],
  });
  record.mutations = mutations;
  syncSelect(select);
}

function enhanceTree(root = document) {
  if (root instanceof HTMLSelectElement) enhance(root);
  else root.querySelectorAll?.('select').forEach(enhance);
}

function onDocumentPointer(event) {
  if (!openState) return;
  const { select, wrapper, popup: surface } = { ...openState, popup };
  if (select === event.target || wrapper.contains(event.target) || surface?.contains(event.target)) return;
  closeSelect(false);
}

function onViewportChange() {
  if (openState) positionPopup();
}

function onDocumentFocus(event) {
  if (!openState) return;
  if (event.target === openState.select || openState.wrapper.contains(event.target)) return;
  closeSelect(false);
}

function onDocumentKey(event) {
  if (event.key === 'Escape' && openState) {
    event.preventDefault();
    event.stopPropagation();
    closeSelect(true);
  }
}

function init() {
  enhanceTree(document);
  observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1) enhanceTree(node);
        }
      }
    }
    if (openState && (!openState.select.isConnected || !openState.wrapper.isConnected)) closeSelect(false);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('pointerdown', onDocumentPointer, true);
  document.addEventListener('focusin', onDocumentFocus, true);
  document.addEventListener('keydown', onDocumentKey, true);
  document.addEventListener('reset', event => {
    setTimeout(() => enhanceTree(event.target), 0);
  }, true);
  window.addEventListener('resize', onViewportChange, true);
  document.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('pagehide', () => closeSelect(false), { once: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

window.QingxiaoSelect = Object.freeze({
  enhanceAll: () => enhanceTree(document),
  refresh: select => syncSelect(select),
  close: () => closeSelect(false),
});
