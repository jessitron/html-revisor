// The docket: the one part of the tool that stays in sight wherever you scroll. Tier III.
import { icon, button } from './widgets.mjs';

var EDIT_MODE = 'edit mode', DIRECTIVE_MODE = 'directive mode';

// Bottom right of the window. It counts the directives, steps through them in document order,
// and holds a save error, or what happened to the open box's element. Rows below it count new
// replies and changes (the notices). It names the mode, then the key that switches it and the
// mode it goes to, "⌘\ directive mode"; a click on its first row switches it, as ⌘\ and m do. A
// click on a row below goes to that row's first.
//
// Adds it to the layer. modeKey(): what the key that switches is called here.
// ports, what the docket tells:
//   update()         something of the docket's own changed: render again, with the facts of now
//   switchMode()     to the other mode
//   step(dir, row)   to the next (dir 1) or previous (-1) of a row: 'directives', 'replies', 'changes'
//   firstReply(), firstChange()   to the first of a row
//   seenAll()        every change is seen
export function createDocket(layer, modeKey, ports) {
  var problem = null;       // what the docket's message says, if anything: a save error, or a notice

  var docket = document.createElement('div');
  docket.className = 'hrv-docket';
  var docketMsg = document.createElement('div');
  docketMsg.className = 'hrv-docket-msg';
  var docketMain = document.createElement('div');
  docketMain.className = 'hrv-docket-main';
  var docketCount = document.createElement('span');
  docketCount.className = 'hrv-count';
  var docketMode = document.createElement('span');
  docketMode.className = 'hrv-mode';
  docketMain.appendChild(icon());
  docketMain.appendChild(docketCount);
  docketMain.appendChild(docketMode);
  // The key that switches, and the mode it goes to, as the editing tag's key says where it goes.
  var docketModeKey = button();
  docketModeKey.className = 'hrv-btn hrv-quiet hrv-switch hrv-mode-key';
  docketModeKey.addEventListener('mousedown', function (e) { e.preventDefault(); });
  docketModeKey.addEventListener('click', function (e) {
    e.stopPropagation();
    ports.switchMode();
  });
  docketMain.appendChild(docketModeKey);
  docketMain.addEventListener('click', function () { ports.switchMode(); });
  docket.appendChild(docketMsg);
  docket.appendChild(docketMain);
  docket.appendChild(stepButton('↑', 'Previous directive (⌥↑)', -1, 'directives'));
  docket.appendChild(stepButton('↓', 'Next directive (⌥↓)', 1, 'directives'));
  // The second row counts new replies, threads where the agent spoke last, and steps through
  // them. A click on it goes to the first. It shows only when there is one.
  var repliesMain = document.createElement('div');
  repliesMain.className = 'hrv-docket-main hrv-row2';
  var replyIcon = document.createElement('span');
  replyIcon.className = 'hrv-icon-reply';
  var repliesCount = document.createElement('span');
  repliesMain.appendChild(replyIcon);
  repliesMain.appendChild(repliesCount);
  repliesMain.title = 'First new reply';
  repliesMain.addEventListener('click', function () { ports.firstReply(); });
  docket.appendChild(repliesMain);
  docket.appendChild(stepButton('↑', 'Previous new reply', -1, 'replies')).classList.add('hrv-row2');
  docket.appendChild(stepButton('↓', 'Next new reply', 1, 'replies')).classList.add('hrv-row2');
  // The third row counts the notices, content changed since you last saw it, steps through
  // them, goes to the first on a click, and acks them all with its check. It shows only when
  // there is one.
  var changesMain = document.createElement('div');
  changesMain.className = 'hrv-docket-main hrv-row3';
  var changesIcon = document.createElement('span');
  changesIcon.className = 'hrv-icon-changes';
  var changesCount = document.createElement('span');
  var seenAll = document.createElement('div');
  seenAll.className = 'hrv-seen-all';
  seenAll.title = 'Seen all: take every mark off';
  seenAll.addEventListener('click', function (e) {
    e.stopPropagation();
    ports.seenAll();
  });
  changesMain.appendChild(changesIcon);
  changesMain.appendChild(changesCount);
  changesMain.appendChild(seenAll);
  changesMain.title = 'First change (c)';
  changesMain.addEventListener('click', function () { ports.firstChange(); });
  docket.appendChild(changesMain);
  docket.appendChild(stepButton('↑', 'Previous change', -1, 'changes')).classList.add('hrv-row3');
  docket.appendChild(stepButton('↓', 'Next change', 1, 'changes')).classList.add('hrv-row3');
  layer.appendChild(docket);

  function stepButton(arrow, title, dir, row) {
    var b = document.createElement('div');
    b.className = 'hrv-step';
    b.textContent = arrow;
    b.title = title;
    b.addEventListener('click', function () { ports.step(dir, row); });
    return b;
  }

  // facts: {directives, newReplies, changes, directing, typingUnsaved}: a count for each row,
  // whether the page is in directive mode, and whether a field's typing has yet to save.
  function render(facts) {
    var n = facts.directives, r = facts.newReplies, c = facts.changes, directing = facts.directing;
    docketCount.textContent = n + (n === 1 ? ' directive' : ' directives');
    docketMode.textContent = directing ? DIRECTIVE_MODE : EDIT_MODE;
    docketModeKey.textContent = modeKey() + ' ' + (directing ? EDIT_MODE : DIRECTIVE_MODE);
    repliesCount.textContent = r + (r === 1 ? ' new reply' : ' new replies');
    changesCount.textContent = c + (c === 1 ? ' change' : ' changes');
    var saves = !problem && facts.typingUnsaved;
    docketMsg.textContent = problem || (saves ? 'saving…' : '');
    docketMain.title = directing
      ? 'Directive mode: a click leaves a directive. Click, ' + modeKey() + ', or m, for edit mode'
      : 'Edit mode: a click edits. Click, ' + modeKey() + ', or m, for directive mode';
    docket.className = 'hrv-docket' + (n === 0 ? ' hrv-none' : '') + (r > 0 || c > 0 ? ' hrv-stacked' : '') +
      (r > 0 ? ' hrv-replying' : '') + (c > 0 ? ' hrv-changing' : '') +
      (directing ? ' hrv-directing' : '') + (problem ? ' hrv-error' : '') + (saves ? ' hrv-saving' : '') + (arrived ? ' hrv-arrived' : '');
  }

  // A reply just came: the docket takes a green ring for 2 s, since its element may be off screen.
  var arrived = false;
  var arrivedTimer = null;
  function replyArrived() {
    arrived = true;
    clearTimeout(arrivedTimer);
    arrivedTimer = setTimeout(function () {
      arrived = false;
      ports.update();
    }, 2000);
    ports.update();
  }

  // The message is a notice, what happened to the open box's element, and not an error.
  var problemIsNotice = false;

  function showProblem(text, isNotice) {
    problem = text;
    problemIsNotice = !!(text && isNotice);
    ports.update();
  }

  // A notice takes the docket's message unless an error holds it.
  function showNotice(text) {
    if (problem && !problemIsNotice) return;
    showProblem(text, true);
  }

  return { render, showProblem, showNotice, replyArrived };
}
