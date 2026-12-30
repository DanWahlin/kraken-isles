const params = new URLSearchParams(location.search);
const island = params.get('island');
const source = params.get('package');
const at = params.get('at') ?? '';
const title = document.querySelector('.card h1')!;
const message = document.querySelector('.card p')!;
const button = document.querySelector<HTMLButtonElement>('#go')!;

try {
  // An Explorer owns its own renderer. Do not load the cove, cast or island shaders to show it.
  if (params.has('studio') && source && island && at.startsWith('explorer:')) {
    document.title = title.textContent = 'Concept Explorer';
    document.querySelector('.choices')!.remove();
    message.textContent = 'Opening your lesson…';
    button.textContent = 'Loading lesson…';
    const { openExplorer } = await import('./explorer-preview');
    await openExplorer(source, island, at);
  } else {
    await import('./play');
  }
} catch (error) {
  console.error(error);
  document.getElementById('start')!.classList.remove('hide');
  title.textContent = 'Couldn’t open the preview';
  message.textContent = error instanceof Error ? error.message : String(error);
  button.textContent = 'Try again';
  button.disabled = false;
  button.onclick = () => location.reload();
}

export {};
