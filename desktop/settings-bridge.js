(() => {
  if (window.qingxiaoSettings) return;
  const params = new URLSearchParams(location.search);
  const embedded = params.get('embedded') === '1';
  const applyFrameTheme = () => {
    if (!document.body) return;
    if (embedded) document.body.dataset.embedded = 'true';
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyFrameTheme, { once: true });
  else applyFrameTheme();
  if (embedded) {
    const style = document.createElement('style');
    style.dataset.qxEmbedded = 'true';
    style.textContent = 'body[data-embedded="true"] aside,body[data-embedded="true"] .name,body[data-embedded="true"] #preview{-webkit-app-region:no-drag}';
    document.head.append(style);
  }

  const post = (type, payload = {}) => {
    if (window.parent && window.parent !== window) window.parent.postMessage({ type, ...payload }, location.origin);
  };
  const download = (name, type, text) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  };
  const request = async (path, options = {}) => {
    const response = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers || {}),
      },
    });
    const text = await response.text();
    let value;
    try { value = text ? JSON.parse(text) : {}; } catch { value = { message: text }; }
    if (!response.ok) throw new Error(value.message || `请求失败（${response.status}）`);
    return value;
  };
  const postJson = (path, value = {}) => request(path, { method: 'POST', body: JSON.stringify(value) });
  const listeners = new Set();
  let poll;
  let revision = -1;
  let pending = 0;
  const sequence = new Map();
  const askParent = (type, payload = {}, fallback) => new Promise(resolve => {
    const id = ++pending;
    const timer = setTimeout(() => {
      sequence.delete(id);
      window.removeEventListener('message', receive);
      resolve(fallback);
    }, 1500);
    const receive = event => {
      if (event.origin !== location.origin || event.data?.type !== `${type}-result` || event.data.id !== id) return;
      clearTimeout(timer);
      sequence.delete(id);
      window.removeEventListener('message', receive);
      resolve(event.data.value);
    };
    sequence.set(id, receive);
    window.addEventListener('message', receive);
    post(type, { id, ...payload });
  });
  const refresh = async () => {
    const state = await request('/qx-pet/ui/state');
    if (state.revision !== revision) {
      revision = state.revision;
      for (const listener of listeners) {
        try { listener(state); } catch (_) {}
      }
    }
    return state;
  };
  const api = {
    get: () => refresh(),
    save: value => postJson('/qx-pet/ui/save', value),
    restore: () => postJson('/qx-pet/ui/restore'),
    resetPosition: () => postJson('/qx-pet/ui/reset-position'),
    precise: value => postJson('/qx-pet/ui/precise', value),
    profile: (id, operation) => postJson('/qx-pet/ui/profile', { id, operation }),
    quietOverride: () => postJson('/qx-pet/ui/quiet-override'),
    diagnosticPreview: () => postJson('/qx-pet/ui/diagnostic/preview'),
    diagnosticClear: () => postJson('/qx-pet/ui/diagnostic/clear'),
    diagnosticExport: async () => download(
      '清宵-离线自检.json',
      'application/json',
      JSON.stringify(await postJson('/qx-pet/ui/diagnostic/preview'), null, 2),
    ),
    exportPreferenceCard: async groups => download(
      '清宵-偏好卡.json',
      'application/json',
      JSON.stringify(await postJson('/qx-pet/ui/pref-card', { groups }), null, 2),
    ),
    openTrial: value => post('qx-pet:open-trial', { payload: value }),
    close: () => post('qx-pet:close-settings'),
    onChange: listener => {
      listeners.add(listener);
      if (!poll) poll = setInterval(() => { void refresh().catch(() => {}); }, 1200);
      return () => {
        listeners.delete(listener);
        if (!listeners.size && poll) {
          clearInterval(poll);
          poll = undefined;
        }
      };
    },
    onTrialReturn: listener => {
      const handler = event => {
        if (event.origin === location.origin && event.data?.type === 'qx-pet:trial-return') listener();
      };
      window.addEventListener('message', handler);
      return () => window.removeEventListener('message', handler);
    },
    onProfileTarget: () => () => {},
    touchZones: () => askParent('qx-pet:touch-zones', {}, []),
    touch: zone => askParent('qx-pet:touch', { zone }, false),
  };
  window.qingxiaoSettings = Object.freeze(api);
})();
