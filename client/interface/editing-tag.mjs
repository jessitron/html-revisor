// The editing tag, above the element you edit: how you edit it, the keys that switch, and
// Revert. Tier III.
import { isHidden } from './page.mjs';
import { TILE } from './placement.mjs';
import { icon, button } from './widgets.mjs';

var TEXT = 'Text', MARKDOWN = 'Markdown';

// The pencil the markers wear, then ⌘\: a click is ⌘\, directive mode with the box in sight.
// Focus stays in what you edit until the switch takes it, so a field's blur closes nothing.
// direct(): what the click does.
export function toDirectiveButton(modeKey, direct) {
  var b = button();
  b.className = 'hrv-btn hrv-quiet hrv-to-directive';
  b.title = 'Leave a directive (' + modeKey() + ')';
  b.appendChild(icon());
  b.appendChild(document.createTextNode(modeKey()));
  b.addEventListener('mousedown', function (e) { e.preventDefault(); });
  b.addEventListener('click', function (e) {
    e.stopPropagation();
    direct();
  });
  return b;
}

// The scope the open box is for wears a tag above its top-left corner: how you edit it,
// "Text" (in place, or an svg label's field) or "Markdown" (in the page), then the key that
// switches, "⌘/ markdown" or "⌘/ text", when it can, then the pencil and ⌘\, which leaves a
// directive: directive mode. A click on either key does what it does. Revert sits at its end,
// once the scope differs from its last commit. An image in its popover, which holds the
// pencil and ⌘\ itself, an svg <text> that can't hold the field, or any scope in directive
// mode, which edits nothing, shows no tag.
//
// layerOrigin: from createLayer. keys: what keysFor gave. ports, what a click does:
//   switchPlace(), revert(), direct(), to directive mode
export function createEditingTag({ layer, layerOrigin }, keys, ports) {
  const { PLACE_KEY, modeKey } = keys;
  var tag = null;           // the open box's tag: its element, in the layer while the box is open
  var modeWord = null, placeKey = null, revertButton = null;

  // A box opens: its tag goes in the layer.
  function open() {
    tag = document.createElement('div');
    tag.className = 'hrv-editing';
    var mode = document.createElement('span');
    mode.className = 'hrv-editing-mode';
    var key = button();
    key.className = 'hrv-btn hrv-quiet hrv-switch';
    key.addEventListener('click', function (e) {
      e.stopPropagation();
      ports.switchPlace();
    });
    var directive = toDirectiveButton(modeKey, ports.direct);
    revertButton = button();
    revertButton.className = 'hrv-btn hrv-quiet';
    revertButton.textContent = 'Revert';
    revertButton.title = 'Put back the content this had at the last commit';
    revertButton.addEventListener('click', function (e) {
      e.stopPropagation();
      ports.revert();
    });
    // Focus stays in what you edit: the text in place keeps its caret through a click here.
    [key, revertButton].forEach(function (b) {
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    });
    tag.appendChild(mode);
    tag.appendChild(key);
    tag.appendChild(directive);
    tag.appendChild(revertButton);
    modeWord = mode;
    placeKey = key;
    layer.appendChild(tag);
  }

  function remove() {
    tag.remove();
    tag = null;
  }

  // What the tag says. now: {id, the box's element; directing, directive mode; inPage, its
  // markdown is in the page; text, its text edits; switches, ⌘/ does something; changed, it
  // differs from its last commit}.
  function sync(now) {
    if (!tag) return;
    var inPage = now.inPage, switches = now.switches;
    var mode = inPage ? MARKDOWN : now.text ? TEXT : '';
    tag.setAttribute('data-for', now.id);
    tag.hidden = now.directing || (!mode && !switches);
    modeWord.textContent = mode;
    modeWord.hidden = !mode;
    placeKey.hidden = !switches;
    placeKey.textContent = PLACE_KEY + ' ' + (inPage ? 'text' : 'markdown');
    placeKey.title = inPage ? 'Edit its text in place' : 'Edit its markdown in the page';
    revertButton.hidden = tag.hidden || !now.changed;
  }

  // Above the scope's top-left corner, its left edge on the pencil's; right of the pencil when
  // the pencil sits above the corner; below the scope at the top of the page. el: the box's
  // element as the page shows it.
  function position(el) {
    if (!tag || tag.hidden) return;
    var rect = el && el.getBoundingClientRect();
    if (!rect || isHidden(rect)) { tag.style.display = 'none'; return; }
    tag.style.display = '';
    var o = layerOrigin();
    var left = rect.left + window.scrollX, top = rect.top + window.scrollY;
    var x = left - TILE >= 2 ? left - TILE : left + TILE / 2 + 2;
    var y = top - tag.offsetHeight - 2;
    if (y < 2) y = rect.bottom + window.scrollY + 2;
    tag.style.left = x - o.x + 'px';
    tag.style.top = y - o.y + 'px';
  }

  return { open, remove, sync, position };
}
