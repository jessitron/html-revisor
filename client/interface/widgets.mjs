// The small parts the tool builds with: its icon, a button, a field's label line, and what a
// field takes, its height and its text. Tier III.

// The html-revisor icon, for every UI element the tool adds.
export function icon() {
  var span = document.createElement('span');
  span.className = 'hrv-icon';
  return span;
}

// A real button, so Tab stops on it and Enter and Space press it. type=button keeps it from
// submitting a form on the page.
export function button() {
  var b = document.createElement('button');
  b.type = 'button';
  return b;
}

// A field's label line: its name, then its actions at the right.
export function label(text) {
  var div = document.createElement('div');
  div.className = 'hrv-label';
  div.textContent = text;
  var actions = Array.prototype.slice.call(arguments, 1);
  if (actions.length === 1) div.appendChild(actions[0]);
  else if (actions.length) {
    var group = document.createElement('span');
    group.className = 'hrv-actions';
    actions.forEach(function (a) { group.appendChild(a); });
    div.appendChild(group);
  }
  return div;
}

export function fieldAction(text, title, onClick) {
  var b = button();
  b.className = 'hrv-btn hrv-quiet hrv-field-action';
  b.textContent = text;
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

// Grow a textarea to fit its text; CSS max-height caps it, and past that it scrolls.
export function fit(ta) {
  ta.style.height = '0px';
  ta.style.height = ta.scrollHeight + ta.offsetHeight - ta.clientHeight + 'px';
}

// Type into a field as the box does: its input handler saves.
export function setField(ta, text) {
  ta.value = text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

// Replace a field's text as if typed: it saves like typing, and the browser's undo takes it back.
export function typeOver(textArea, text) {
  textArea.focus();
  textArea.select();
  var typed = text ? document.execCommand('insertText', false, text) : document.execCommand('delete');
  if (!typed) {
    textArea.value = text;
    textArea.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
