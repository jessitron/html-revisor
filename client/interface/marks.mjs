// The marks: what the tool shows beside and around the page's elements. Crop marks on the one
// under the pointer and on the open box's, a marker on each with a thread, a check tile and
// green crop marks on each that changed since you last saw it, and the tip. Tier III.
import { elementFor, innerFirst, isHidden } from './page.mjs';
import { markerSpot } from './placement.mjs';

var SEEN = 'Seen: take this mark off';

// Adds the crops and the tip to the layer, which createLayer gave.
// ports, what the marks ask, each with the answer as it is now, and what they tell:
//   boxElement()   the open box's element, or null
//   shownAs(id)    the element, or the field that stands in for it
//   lastSaid(id)   {text, reply}: what was said last in the element's thread, or null
//   because(id)    what the agent said its change to the element is for, or ''
//   opened(id)     a click on a marker
//   seen(id)       a click on a check tile
export function createMarks({ layer, layerOrigin, makeCrop, positionCrop }, ports) {
  var markers = {};         // id -> marker element
  var noticeMarks = {};     // id -> {crop, tile}

  // ---- hover ----

  var hovered = null;
  var flashed = null;       // the element the docket just stepped to; its marks show for a moment
  var hoverCrop = makeCrop('hrv-crop');
  var selectedCrop = makeCrop('hrv-crop hrv-selected');

  // The open box's element shows its heavier marks instead.
  function positionHover() {
    var el = flashed || hovered;
    positionCrop(hoverCrop, el && el !== ports.boxElement() ? el : null);
  }

  function setHover(el) {
    if (el === hovered) return;
    hovered = el;
    positionHover();
  }

  // el: an element, or null as its moment ends.
  function flash(el) {
    flashed = el;
    positionHover();
  }

  // The heavier marks, on the open box's element as the page shows it, or on none.
  function positionSelected(el) {
    positionCrop(selectedCrop, el);
  }

  // Some elements left the page.
  function dropGone() {
    if (hovered && !hovered.isConnected) hovered = null;
    if (flashed && !flashed.isConnected) flashed = null;
  }

  // ---- markers ----

  // A notice's check tile places the same way, as a marker: beside its element's marker, the
  // marker nearest, or alone in the marker's spot.
  function positionMarkers() {
    var o = layerOrigin();
    var els = [];
    function add(tile, id, second) {
      var el = ports.shownAs(id);
      var rect = el && el.getBoundingClientRect();
      if (!rect || isHidden(rect)) { tile.style.display = 'none'; return; }
      els.push({ tile: tile, el: el, rect: rect, second: second });
    }
    for (var id in markers) add(markers[id], id, false);
    for (var n in noticeMarks) add(noticeMarks[n].tile, n, true);
    // Later in the document first, so a child places before its parent; an element's marker
    // before its check tile.
    els.sort(function (a, b) {
      if (a.el === b.el) return a.second ? 1 : -1;
      return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1;
    });
    var placed = [];
    els.forEach(function (m) {
      var spot = markerSpot(m.rect.left + window.scrollX, m.rect.top + window.scrollY, placed);
      placed.push(spot);
      var marker = m.tile;
      marker.style.display = 'block';
      marker.style.left = spot.x - o.x + 'px';
      marker.style.top = spot.y - o.y + 'px';
    });
    positionTip();
  }

  // Make the marker match the thread: a pencil, or a bubble for a new reply.
  // A marker added or removed can move the others. In edit mode a click on one is ⌘\ on its
  // element: directive mode, its box in sight, focus in the directive.
  // thread: {fresh, working}, a new reply or an agent at work on your turn; null for no thread.
  function syncMarker(id, thread) {
    if (thread) {
      var marker = markers[id];
      if (!marker) {
        marker = document.createElement('div');
        marker.className = 'hrv-marker';
        marker.setAttribute('data-for', id);
        // Focus stays where it is until the click: an image's or a label's field saves and goes
        // as the box shows, not as a click away.
        marker.addEventListener('mousedown', function (e) { e.preventDefault(); });
        marker.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          hideTip();
          ports.opened(id);
        });
        marker.addEventListener('mouseenter', function () { showTip(id); });
        marker.addEventListener('mouseleave', hideTip);
        layer.appendChild(marker);
        markers[id] = marker;
      }
      var fresh = thread.fresh, working = thread.working;
      marker.classList.toggle('hrv-answered', fresh);
      marker.classList.toggle('hrv-working', working);
      var said = ports.lastSaid(id);
      marker.setAttribute('aria-label', said ? (fresh ? 'New reply: ' : working ? 'Agent working on: ' : '') + said.text : 'Directive');
    } else if (markers[id]) {
      markers[id].remove();
      delete markers[id];
    }
    positionMarkers();
  }

  // The IDs with a marker.
  function marked() {
    return Object.keys(markers);
  }

  // ---- the tip ----

  // Our own tooltip, in the material: what was said last, beside the marker under the pointer.
  var tip = document.createElement('div');
  tip.className = 'hrv-tip';
  tip.style.display = 'none';
  layer.appendChild(tip);
  var tipId = null;
  var tipOfNotice = false;   // the tip is beside a check tile, and says what the change is for

  function showTip(id, ofNotice) {
    tipId = id;
    tipOfNotice = !!ofNotice;
    positionTip();
  }

  function hideTip() {
    tipId = null;
    tip.style.display = 'none';
  }

  // Above the marker, left edges aligned; below it with no room above. Kept inside the window.
  function positionTip() {
    var marker = tipId && (tipOfNotice ? noticeMarks[tipId] && noticeMarks[tipId].tile : markers[tipId]);
    var because = tipId && tipOfNotice && ports.because(tipId);
    var said = tipId && (tipOfNotice ? because && { text: because, reply: true } : ports.lastSaid(tipId));
    if (!marker || marker.style.display === 'none' || !said) { hideTip(); return; }
    tip.textContent = said.text;
    tip.className = 'hrv-tip' + (said.reply ? ' hrv-tip-reply' : '');
    tip.style.display = 'block';
    var o = layerOrigin();
    var m = marker.getBoundingClientRect();
    var viewW = document.documentElement.clientWidth;
    var width = tip.offsetWidth, height = tip.offsetHeight;
    var left = Math.max(8, Math.min(m.left, viewW - width - 8));
    var top = m.top - height - 6;
    if (top < 8) top = m.bottom + 6;
    tip.style.left = left + window.scrollX - o.x + 'px';
    tip.style.top = top + window.scrollY - o.y + 'px';
  }

  // ---- notices ----

  // Content that changed since you last saw it wears green crop marks, and a check tile placed
  // as a marker is (positionMarkers), beside the element's marker when it has one. Clicking the
  // tile acks the notice:
  // the mark goes at once, and the server's answer is the truth. An element the tab doesn't have
  // (new on disk, shown after a reload) wears none; one whose content changed on disk wears its
  // mark over what the tab still shows.

  // Mark what the notices name. list: [{id}], in document order.
  function syncNotices(list) {
    var wanted = {};
    list.forEach(function (n) { if (elementFor(n.id)) wanted[n.id] = true; });
    for (var id in noticeMarks) {
      if (wanted[id]) continue;
      noticeMarks[id].crop.remove();
      noticeMarks[id].tile.remove();
      delete noticeMarks[id];
    }
    for (var w in wanted) {
      if (!noticeMarks[w]) noticeMarks[w] = noticeMark(w);
      // With the agent's words, our tip says both; the browser's own tooltip would cover it.
      var because = ports.because(w), tile = noticeMarks[w].tile;
      tile.title = because ? '' : SEEN;
      tile.setAttribute('aria-label', because ? because + ' ' + SEEN : SEEN);
    }
    positionNotices();
    positionMarkers();
  }

  function noticeMark(id) {
    var tile = document.createElement('div');
    tile.className = 'hrv-seen';
    tile.setAttribute('data-for', id);
    tile.addEventListener('mouseenter', function () { showTip(id, true); });
    tile.addEventListener('mouseleave', hideTip);
    tile.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      ports.seen(id);
    });
    layer.appendChild(tile);
    return { crop: makeCrop('hrv-crop hrv-notice'), tile: tile };
  }

  // The crop marks; the tiles place with the markers (positionMarkers).
  function positionNotices() {
    for (var id in noticeMarks) positionCrop(noticeMarks[id].crop, elementFor(id));
  }

  function hasNotice(id) {
    return !!noticeMarks[id];
  }

  // The marked elements the tab has, inner first: what the docket counts and steps through.
  function noticeElements() {
    return Object.keys(noticeMarks).map(elementFor).filter(Boolean)
      .sort(function (a, b) { return innerFirst(a, b) ? -1 : 1; });
  }

  return {
    setHover, positionHover, flash, positionSelected, dropGone,
    syncMarker, positionMarkers, marked, showTip, hideTip,
    syncNotices, positionNotices, hasNotice, noticeElements,
  };
}
