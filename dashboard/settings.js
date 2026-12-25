import { showFlags } from './flags.js';
export const modeNames = { off: 'Off', builtin: 'Built-in', full: 'Full' };
const dialog = document.querySelector('#settings');
const form = dialog.querySelector('form');
const choices = form.querySelector('fieldset');
const save = form.querySelector('[type=submit]');
const dismiss = form.querySelectorAll('[data-dismiss]');
const retry = form.querySelector('[data-retry]');
const error = form.querySelector('#settings-error');
const guidance = form.querySelector('#guidance');
const readOnly = form.querySelector('#read-only');
const recovery = form.querySelector('#recovery');
const command = recovery.querySelector('code');
const copy = form.querySelector('[data-copy]');
const toast = document.querySelector('#saved');
export const settingsOpen = () => dialog.open;

let current,
  onSave,
  saving = false,
  timer;
let request;

function selectionChanged() {
  const mode = form.elements.security.value;
  const changed = mode !== current.security;
  save.disabled = saving || current.readOnly || !changed;
  save.hidden = current.readOnly;
  readOnly.hidden = retry.hidden = !current.readOnly;
  recovery.hidden = copy.hidden = !current.readOnly || !changed;
  if (current.readOnly) {
    readOnly.textContent = 'Read-only session. Saved coverage is ' + modeNames[current.security] + '.';
    command.textContent = 'prw dashboard --security ' + mode;
    copy.textContent = 'Copy command';
  }
  guidance.textContent =
    mode !== 'full'
      ? 'Existing reviews stay unchanged. The watcher picks up changes on its next poll.'
      : current.agent === 'opencode'
        ? 'OpenCode cannot run the dedicated read-only pass. Full coverage will be incomplete.'
        : 'Missing tools are reported as incomplete coverage. Existing reviews stay unchanged.';
}

function showError(message, reload) {
  error.textContent = message;
  error.hidden = false;
  retry.hidden = !reload;
  choices.disabled = reload;
  save.disabled = reload;
}

async function readSettings() {
  current = null;
  form.reset();
  save.hidden = false;
  readOnly.hidden = recovery.hidden = copy.hidden = true;
  choices.disabled = save.disabled = retry.hidden = error.hidden = true;
  guidance.textContent = 'Loading settings…';
  request = new AbortController();
  try {
    const response = await fetch('settings', { signal: request.signal });
    if (!response.ok) throw new Error();
    current = await response.json();
    choices.disabled = false;
    form.elements.security.value = current.security;
    selectionChanged();
    form.querySelector('input:checked').focus({ preventScroll: true });
  } catch (err) {
    if (err.name === 'AbortError') return;
    guidance.textContent = '';
    showError('Could not load SecurityWatch settings. Check the local configuration and reload.', true);
  }
}

export function openSettings(changed, flagChanged) {
  onSave = changed;
  toast.hidden = true;
  dialog.showModal();
  readSettings();
  showFlags(flagChanged);
}

form.addEventListener('change', selectionChanged);
retry.addEventListener('click', readSettings);
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(command.textContent);
    copy.textContent = 'Copied';
  } catch {
    error.textContent = 'Select the command above and copy it manually.';
    error.hidden = false;
  }
});
for (const button of dismiss) button.addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => request?.abort());
dialog.addEventListener('cancel', (event) => {
  if (saving) event.preventDefault();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (save.disabled || saving || !current) return;
  const security = form.elements.security.value;
  saving = true;
  save.disabled = choices.disabled = error.hidden = true;
  for (const button of dismiss) button.disabled = true;
  save.textContent = 'Saving…';
  let response, denied;
  try {
    response = await fetch('settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ previous: current.security, security }),
    });
    if (response.status === 403) {
      const body = await response.json().catch(() => null);
      denied = body?.error === 'read_only';
    }
  } catch {
    // The server may have stopped while settings were open.
  } finally {
    saving = false;
    for (const button of dismiss) button.disabled = false;
    save.textContent = 'Save changes';
  }
  if (denied) {
    current.readOnly = true;
    choices.disabled = false;
    selectionChanged();
    return;
  }
  if (response?.status === 423) {
    showError('Another save is in progress. Try again in a moment.', false);
    return;
  }
  if (response?.status === 409) {
    showError('Coverage changed elsewhere. Reload the current setting before saving.', true);
    return;
  }
  if (!response?.ok) {
    showError('Could not save changes. Check that PRWatch can write its configuration and try again.', false);
    return;
  }
  dialog.close();
  onSave(security);
  toast.textContent = 'SecurityWatch · ' + modeNames[security] + ' saved for future reviews';
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => {
    toast.hidden = true;
  }, 4000);
});
