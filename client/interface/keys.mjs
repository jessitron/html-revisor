// The keys the tool takes: what each is called on this machine, and which one an event is.
// Tier III.

// The keys that go by another name off a Mac, and the box's hint, which names one. platform: the
// browser's word for the machine, navigator.platform.
export function keysFor(platform) {
  var MAC = /Mac|iPhone|iPad/.test(platform);
  var HINT = (MAC ? '⌘↵' : 'Ctrl+Enter') + ' or esc to close';
  // Clear's hotkey: Option-Command-Backspace (Ctrl+Alt+Backspace elsewhere). In a textarea,
  // ⌘⌫ and ⌥⌫ delete text, and the browser takes ⌘⇧⌫; nothing claims this one.
  var CLEAR_KEY = MAC ? '⌥⌘⌫' : 'Ctrl+Alt+Backspace';
  // ⌘/ (Ctrl+/ elsewhere) switches a scope between its text in place and its markdown in the page.
  var PLACE_KEY = MAC ? '⌘/' : 'Ctrl+/';
  // Stepping the box out to the scope that holds its element, and back in: ⌘> and ⌘<, which go
  // the way the bar's › points (Ctrl+> and Ctrl+< elsewhere). Chrome on a Mac takes ⌥⌘↑ and
  // ⌥⌘↓ to cycle focus through its toolbars, and ⌘, for its settings; neither Chrome's nor
  // macOS's shortcut lists name ⌘< or ⌘>.
  var UP_KEY = MAC ? '⌘>' : 'Ctrl+>', DOWN_KEY = MAC ? '⌘<' : 'Ctrl+<';
  // ⌘\ (Ctrl+\ off a Mac) switches the mode from anywhere, typing or not; m does outside a text field.
  function modeKey() { return MAC ? '⌘\\' : 'Ctrl+\\'; }
  return { HINT: HINT, CLEAR_KEY: CLEAR_KEY, PLACE_KEY: PLACE_KEY, UP_KEY: UP_KEY, DOWN_KEY: DOWN_KEY, modeKey: modeKey };
}

export function isModeKey(e) {
  return e.key === '\\' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
}

export function isPlaceKey(e) {
  return e.key === '/' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
}

// The step a key asks for: 1 out (⌘>), -1 back in (⌘<), 0 none. ⌘ with the key itself, or
// ⌘⇧ with the comma and period keys, where a layout gives the shifted key another name.
export function stepKey(e) {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return 0;
  if (e.key === '>' || (e.shiftKey && e.code === 'Period')) return 1;
  if (e.key === '<' || (e.shiftKey && e.code === 'Comma')) return -1;
  return 0;
}

var MARKS = { b: 'strong', i: 'em' };

export function markKey(e) {
  return (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && MARKS[e.key.toLowerCase()];
}

// Whether a key pressed on t goes to something you type in.
export function typingSomewhere(t) {
  return t instanceof Element && (t.isContentEditable || !!t.closest('input, textarea, select'));
}
