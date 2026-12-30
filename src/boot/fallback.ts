/**
 * PLAN §14.4 stub: devices without WebGL2 or with software rendering will get the
 * 2D Chart & Logbook mode (Phase 1). For now, explain and link to the selected course,
 * loaded on demand so the boot chunk doesn't carry it.
 */
export function showFallback(reason: 'no-webgl2' | 'software' | 'lost'): void {
  if (reason === 'lost') return showLost();
  const message =
    reason === 'no-webgl2'
      ? "Your browser couldn't start 3D graphics, so the isles can't load. If your browser supports WebGL2 or WebGPU, its graphics may be restarting: try again in a moment, or restart your browser."
      : "Your browser isn't using the graphics card (hardware acceleration may be off), so 3D would be too slow.";
  const root = document.getElementById('loading');
  if (!root) return;
  root.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'ld';
  box.style.maxWidth = '32em';
  box.style.padding = '0 1.5em';
  const h = document.createElement('p');
  h.id = 'loadTitle';
  h.textContent = 'KRAKEN ISLES';
  const p = document.createElement('p');
  p.textContent = `${message} A 2D Chart & Logbook mode is coming. Until then, you can follow the course directly.`;
  box.append(h, p);
  if (reason === 'no-webgl2') box.append(retryButton());
  root.append(box);
  void Promise.all([import('../course/catalog'), import('../learn/course/chapters')])
    .then(([{ COURSE }, { courseHome }]) => {
      const a = document.createElement('a');
      a.href = courseHome(COURSE);
      a.textContent = `Open the ${COURSE.title} course ↗`;
      a.style.color = 'inherit';
      box.append(a);
    })
    .catch(() => {});
}

function retryButton(): HTMLButtonElement {
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.id = 'fallbackRetry';
  retry.textContent = 'Try again';
  retry.style.cssText =
    'min-height:44px;min-width:44px;padding:0 1.2em;margin:0 0 1em;font:inherit;cursor:pointer';
  retry.addEventListener('click', () => location.reload());
  return retry;
}

/** Over the stopped game: its loading screen has gone by now. */
function showLost(): void {
  document.getElementById('loading')?.remove();
  const root = document.createElement('div');
  root.id = 'loading';
  root.setAttribute('role', 'alert');
  const box = document.createElement('div');
  box.className = 'ld';
  box.style.cssText = 'max-width:32em;padding:0 1.5em';
  const p = document.createElement('p');
  p.textContent = "Your device's graphics stopped, so the game can't go on. Your voyage is saved.";
  const retry = retryButton();
  box.append(p, retry);
  root.append(box);
  document.body.append(root);
  retry.focus();
}
