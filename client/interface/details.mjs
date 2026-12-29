// The page's <details>, as you left them. One you opened or closed stays so when the page takes
// new HTML and when it reloads; one you never touched is as the file has it. It is kept in the
// tab's storage, by page and element ID, and goes nowhere else: how you read a page is no change
// to it. Tier III.

// page: the page's path.
export function createDetails(page) {
  var key = 'hrv-details:' + page;
  var left = read();            // id -> true or false: open or shut, as you left it
  var shown = new WeakMap();    // a details -> whether it was open when the tool last saw it

  function read() {
    try { return JSON.parse(sessionStorage.getItem(key)) || {}; } catch (e) { return {}; }
  }

  // The browser says a details turned, or may be about to say so: the event comes after the turn.
  // One the tool put in the page open is as it was shown, so that is no news.
  function turned(el) {
    if (!shown.has(el) || shown.get(el) === el.open) return;
    shown.set(el, el.open);
    left[el.getAttribute('data-hrv')] = el.open;
    try { sessionStorage.setItem(key, JSON.stringify(left)); } catch (e) { /* storage off: it holds until a reload */ }
  }

  function each(root, f) {
    Array.prototype.forEach.call(root.querySelectorAll('details[data-hrv]'), f);
  }

  // The details in root, which is the page or HTML on its way into it, as you left them. Gives root.
  function dress(root) {
    each(document, turned);
    each(root, function (el) {
      var id = el.getAttribute('data-hrv');
      if (id in left && el.hasAttribute('open') !== left[id]) el.toggleAttribute('open', left[id]);
      shown.set(el, el.hasAttribute('open'));
    });
    return root;
  }

  return { turned: turned, dress: dress };
}
