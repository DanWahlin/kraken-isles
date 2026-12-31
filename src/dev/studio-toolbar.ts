// Injected only by Studio's temporary draft server, never by the published game.
const origin = new URLSearchParams(location.search).get('studio');
if (origin && /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(origin) && window.opener) {
  const bar = document.createElement('div');
  bar.role = 'toolbar';
  bar.ariaLabel = 'Course Studio preview';
  bar.style.cssText =
    'position:fixed;z-index:2147483646;top:6px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:4px;max-width:98vw;padding:4px;border:1px solid #ffe1a343;border-radius:16px;background:#071622ee;font:14px system-ui;color:white';
  const status = document.createElement('span');
  status.role = 'status';
  status.style.cssText =
    'position:absolute;top:100%;background:#071622;left:0;right:0;text-align:center;color:#ffe1a3';
  let timeout = 0;
  function button(label: string, click: () => void) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText =
      'color:#ffe1a3;padding:0 9px;font:inherit;min-width:44px;min-height:44px;border-radius:12px;border:1px solid #ffe1a350;background:#173446;cursor:pointer';
    button.onclick = click;
    bar.append(button);
  }
  function send(action: string) {
    if (timeout) return;
    status.textContent = 'Preparing preview…';
    window.opener.postMessage(action, origin!);
    timeout = window.setTimeout(() => {
      timeout = 0;
      status.textContent = 'Return to Studio and reopen Preview.';
    }, 30000);
  }
  button('← Studio', () => {
    window.opener.focus();
    window.close();
  });
  button('Restart', () => location.reload());
  button('Next activity', () => send('next'));
  button('Reload edits', () => send('reload'));
  button('−', () => {
    const children = bar.querySelectorAll('button');
    const hide = !children[0].hidden;
    children.forEach((b, i) => {
      if (i < children.length - 1) b.hidden = hide;
      else b.textContent = hide ? '＋' : '−';
    });
  });
  bar.lastElementChild!.setAttribute('aria-label', 'Toggle preview controls');
  bar.append(status);
  document.body.append(bar);
  window.addEventListener('message', (event) => {
    if (event.source !== window.opener || event.origin !== origin || !timeout) return;
    clearTimeout(timeout);
    timeout = 0;
    if (event.data.error) status.textContent = event.data.error;
    else if (event.data.url) location.replace(event.data.url);
  });
}
export {};
