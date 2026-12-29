// The size you dragged the box to, kept in the browser's storage for every box, across reloads:
// {width, field}, the box's width and how far its fields grow, or null for the usual size.
// Tier III.

var SIZE_KEY = 'hrv-box-size';

export function readBoxSize() {
  try { return JSON.parse(localStorage.getItem(SIZE_KEY)) || null; } catch (e) { return null; }
}

export function saveBoxSize(boxSize) {
  try {
    if (boxSize) localStorage.setItem(SIZE_KEY, JSON.stringify(boxSize));
    else localStorage.removeItem(SIZE_KEY);
  } catch (e) { /* storage off: the size holds for this tab only */ }
}
