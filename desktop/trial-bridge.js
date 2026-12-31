(() => {
  if (window.qxTrialWindow) return;
  const params = new URLSearchParams(location.search);
  if (params.get('embedded') === '1') {
    const mark = () => { if (document.body) document.body.dataset.embedded = 'true'; };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mark, { once: true });
    else mark();
    const style = document.createElement('style');
    style.dataset.qxEmbedded = 'true';
    style.textContent = 'body[data-embedded="true"] header,body[data-embedded="true"] .name{-webkit-app-region:no-drag}';
    document.head.append(style);
  }
  const post = (type, payload = {}) => {
    if (window.parent && window.parent !== window) window.parent.postMessage({ type, ...payload }, location.origin);
  };
  const download = (name, type, value) => {
    const url = URL.createObjectURL(value instanceof Blob ? value : new Blob([value], { type }));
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
  const getJson = path => request(path);
  const postJson = (path, value = {}) => request(path, { method: 'POST', body: JSON.stringify(value) });
  window.qxTrialWindow = Object.freeze({
    close: () => post('qx-pet:trial-close'),
    visible: listener => {
      listener(true);
      return () => {};
    },
    saveOutput: async (kind, bytes) => {
      const ext = kind === 'webm' ? 'webm' : 'png';
      const mime = ext === 'webm' ? 'video/webm' : 'image/png';
      const blob = new Blob([bytes], { type: mime });
      return download(`清宵-角色-${Date.now()}.${ext}`, mime, blob);
    },
    saveObservation: async value => download(
      '清宵-小屋观察.json',
      'application/json',
      JSON.stringify(value, null, 2),
    ),
    packLibrary: () => getJson('/qx-pet/ui/motion-pack'),
    packRead: value => postJson('/qx-pet/ui/motion-pack/read', { value }),
    packBegin: (token, move) => postJson('/qx-pet/ui/motion-pack/begin', { token, move }),
    packPlayed: (token, move, proof) => postJson('/qx-pet/ui/motion-pack/played', { token, move, proof }),
    packEnable: token => postJson('/qx-pet/ui/motion-pack/enable', { token }),
    packActivate: id => postJson('/qx-pet/ui/motion-pack/activate', { id }),
    packRemove: id => postJson('/qx-pet/ui/motion-pack/remove', { id }),
    layout: () => getJson('/qx-pet/ui/avoid/layout'),
    avoidPreview: value => postJson('/qx-pet/ui/avoid/preview', value),
    avoidApply: (id, mode) => postJson('/qx-pet/ui/avoid/apply', { id, mode }),
    avoidCancel: () => postJson('/qx-pet/ui/avoid/cancel', {}),
  });
})();
