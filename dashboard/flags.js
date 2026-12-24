// The Beta list in Settings: one switch for each feature flag. Each switch saves at once.
const section = document.querySelector('#beta');
const list = section.querySelector('#flags');
const error = section.querySelector('#flags-error');
let onChange;

function fail(message) {
  error.textContent = message;
  error.hidden = false;
}

export async function showFlags(changed) {
  onChange = changed;
  section.hidden = error.hidden = true;
  list.replaceChildren();
  try {
    const response = await fetch('flags');
    if (!response.ok) return;
    const { flags, readOnly } = await response.json();
    list.replaceChildren(...flags.map((flag) => row(flag, readOnly)));
    section.hidden = !flags.length;
    if (readOnly) fail('Read-only session. Open the dashboard from a terminal that can write settings.');
  } catch {
    // Settings shows its own error when the server is gone.
  }
}

function row(flag, readOnly) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  Object.assign(input, { type: 'checkbox', name: flag.name, checked: flag.on, disabled: readOnly });
  input.setAttribute('role', 'switch');
  const text = document.createElement('span');
  const name = document.createElement('b');
  const hint = document.createElement('small');
  name.textContent = flag.label;
  hint.textContent = flag.hint;
  text.append(name, hint);
  label.append(input, text);
  input.addEventListener('change', async (event) => {
    event.stopPropagation(); // Not part of the SecurityWatch form.
    const on = input.checked;
    input.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch('flags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: flag.name, on }),
      });
      if (!response.ok) throw new Error();
      onChange(flag.name, on);
    } catch {
      input.checked = !on;
      fail('Not saved. Try again.');
    } finally {
      input.disabled = false;
      input.focus();
    }
  });
  return label;
}
