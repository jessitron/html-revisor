// The notices the tab has heard, less those you've acked: what changed since you last saw it.
// Tier II.

// list: [{id, kind, because?}], in document order, as the server gave them. holds(outerId, innerId):
// whether one element holds the other in the page.
export function createNotices(list, { holds = function () { return false; } } = {}) {
  var notices = {
    list: list,             // the notices to show: the server's, less any ack still on its way
    heard: list,            // the server's last word
    becauseOf, hear, ack, settle
  };
  var acking = {};          // id (or 'all') -> acks of it on their way to the server

  // What the agent said its change to the element is for, if it said.
  function becauseOf(id) {
    for (var i = 0; i < notices.list.length; i++) if (notices.list[i].id === id) return notices.list[i].because || '';
    return '';
  }

  // Take the server's notices, less any ack still on its way.
  function hear(list) {
    notices.heard = list;
    notices.list = acking.all ? [] : list.filter(function (n) { return !beingAcked(n.id); });
  }

  // An ack takes its element's mark and every mark inside it.
  function beingAcked(id) {
    if (acking[id]) return true;
    return Object.keys(acking).some(function (a) { return holds(a, id); });
  }

  // An ack of id, or of 'all', goes on its way. The list follows when you hear() again.
  function ack(id) {
    acking[id] = (acking[id] || 0) + 1;
  }

  // The server answered it, or didn't. As for ack, hear() then.
  function settle(id) {
    if (--acking[id] <= 0) delete acking[id];
  }

  return notices;
}
