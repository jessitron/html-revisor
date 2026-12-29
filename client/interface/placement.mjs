// Where the box and the markers go: arithmetic on rectangles, with no page. Tier III, beside the
// modules that measure the page and move things on it.

export function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(n, hi));
}

// The middle of the overlap of [a0,a1] and [b0,b1], or of [a0,a1] if they don't meet.
function overlapMiddle(a0, a1, b0, b1) {
  var lo = Math.max(a0, b0), hi = Math.min(a1, b1);
  return lo <= hi ? (lo + hi) / 2 : (a0 + a1) / 2;
}

// ---- the box ----

// The box opens beside its element, never over it: below, above, right, or left, the first
// with room in the viewport. The side it gets stays while it still fits, so the box doesn't
// flip as the element grows under typing. When no side fits (a tall element, a narrow screen),
// the box pins to the viewport edge farthest from the visible part of the element.
// Along the other axis it starts at the element's edge, shifts to stay in view, and keeps
// overlapping the element's span so the notch can point at it.

export const BOX_MARGIN = 8;   // between the box and the viewport edge
var BOX_GAP = 16;     // between the element and the box: the crop gap, the notch, air
var NOTCH_END = 12;   // the notch stays this far from the box's corners
export const BOX_WIDTH = 320;   // until you drag it (grip in box-view.mjs)

// The box's width in a window vw wide: the width it wants, or what fits.
export function boxWidth(wanted, vw) {
  return Math.min(wanted, vw - 2 * BOX_MARGIN);
}

// r: the element's rectangle in the window. view and box: {width, height}. was: the side the box
// is on, if it's on one. Gives {side, pointing, left, top, notch}: the side it gets, null when none
// fits; the side of the element it is on either way, for the notch; its place in the window; and how
// far along its edge the notch sits.
export function boxSpot(r, view, box, was) {
  var vw = view.width, vh = view.height, w = box.width, h = box.height;
  var m = BOX_MARGIN, g = BOX_GAP;
  var fits = {
    below: r.bottom + g + h <= vh - m,
    above: r.top - g - h >= m,
    right: r.right + g + w <= vw - m,
    left: r.left - g - w >= m
  };
  var side = fits[was] ? was : null;
  ['below', 'above', 'right', 'left'].forEach(function (s) {
    if (!side && fits[s]) side = s;
  });
  var pointing = side;   // which side of the element the box is on, for the notch
  if (!side) {
    var visTop = clamp(r.top, 0, vh), visBottom = clamp(r.bottom, 0, vh);
    pointing = (visTop + visBottom) / 2 > vh / 2 ? 'above' : 'below';
  }

  var left, top, notch;
  if (pointing === 'below' || pointing === 'above') {
    left = clamp(r.left, m, vw - m - w);
    left = clamp(left, r.left - w + 2 * NOTCH_END, r.right - 2 * NOTCH_END);
    if (!side) top = pointing === 'above' ? m : vh - m - h;
    else top = side === 'below' ? r.bottom + g : r.top - g - h;
    notch = clamp(overlapMiddle(r.left, r.right, Math.max(0, left), Math.min(vw, left + w)) - left, NOTCH_END, w - NOTCH_END);
  } else {
    left = side === 'right' ? r.right + g : r.left - g - w;
    top = clamp(r.top, m, vh - m - h);
    top = clamp(top, r.top - h + 2 * NOTCH_END, r.bottom - 2 * NOTCH_END);
    notch = clamp(overlapMiddle(r.top, r.bottom, Math.max(0, top), Math.min(vh, top + h)) - top, NOTCH_END, h - NOTCH_END);
  }
  return { side: side, pointing: pointing, left: left, top: top, notch: notch };
}

// ---- the markers ----

// Each marker sits outside its element's box and flush against it: it never covers what it
// marks, and a gap would make it read as a neighbor's. It covers the crop mark at that corner.
// Its pencil tip points down-right at the element. The first choice is the left side,
// top-aligned with the element's first line; with no room there, above the top-left corner.
// A marker that would land on one already placed steps outward, further left or further up.
// Inner elements go first, so a section and its first paragraph show two markers side by side.
// A notice's check tile is one more such tile, next after its element's marker.
export const TILE = 20;
var STEP = TILE + 2;

function overlaps(a, b) {
  return a.x < b.x + TILE && b.x < a.x + TILE && a.y < b.y + TILE && b.y < a.y + TILE;
}

// Where the tile for an element at x, y on the page goes, past the tiles placed already.
export function markerSpot(x, y, placed) {
  var spot = { x: x - TILE, y: y };
  var dx = -STEP, dy = 0;
  if (spot.x < 2) {
    spot = { x: Math.max(2, x - TILE / 2), y: y - TILE };
    dx = 0; dy = -STEP;
  }
  for (var i = 0; i < 20 && placed.some(function (p) { return overlaps(p, spot); }); i++) {
    if (spot.x + dx < 2 || spot.y + dy < 2) break;
    spot = { x: spot.x + dx, y: spot.y + dy };
  }
  return { x: Math.max(2, spot.x), y: Math.max(2, spot.y) };
}
