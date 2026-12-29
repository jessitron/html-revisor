// Editing in the page: the mode, and the open box's element in its editing state, which is its
// text in place, its markdown in the page, or a field of its own for an image or a label; and
// where the caret goes between them. Tier I.
import { offsetIn } from './domain/caret-spot.mjs';
import { rebase, groundOf } from './domain/rebase.mjs';
import { createAsks } from './interface/asks.mjs';
import { createEditingTag } from './interface/editing-tag.mjs';
import { isPlaceKey, stepKey, markKey } from './interface/keys.mjs';
import { createMarkdownField } from './interface/markdown-field.mjs';
import { elementFor, SPACE, scrollToShow } from './interface/page.mjs';
import { linkAround, linkText, markText } from './interface/rich-edits.mjs';
import { collapseSpace, draftHtml, takesLines } from './interface/rich-text.mjs';
import { caretAtEnd, selectionIn, selectKept, spotOf, textOf, textRuns } from './interface/selection.mjs';
import { fit, setField, typeOver } from './interface/widgets.mjs';

var MARK_INPUTS = { formatBold: 'strong', formatItalic: 'em' };

// copy: the page copy. queue: the save queue. ports, from main.mjs:
//   layer     the parts createLayer gave. keys: what keysFor gave
//   session   the open box's session (domain/box-session.mjs), one object whichever box is open
//   view      the box as you see it (interface/box-view.mjs)
//   box       closeBox(by), stepScope(dir), syncActions()
//   rules     which scope edits how (interface/scope-rules.mjs)
//   takeHeld()   the answers that waited for a text to leave place go in the page
//   syncMarker(id), updateDocket(), scheduleSave(kind, id), schedulePosition()
// main.mjs adds textInput, beforeInput, and textKey to the page, each in its place among its
// listeners.
export function createEditing(copy, queue, ports) {
  const { session, view, box, syncMarker, updateDocket, scheduleSave, schedulePosition } = ports;
  const { isScope, isTextScope, isLabel, isImage, canGoInPage, hasEditingState } = ports.rules;
  var directing = true;     // directive mode, or edit mode
  var heldSpot = null;      // where the caret goes as edit mode comes back: the click that opened the box, or where it was
  var textEl = null;        // the element whose text is in place
  var fieldTyped = false;   // the markdown field holds what you typed, not in the file yet, or refused
  var ground = null;        // the markdown the field had as it came in the page (rebase.mjs), or null when what you type takes the place of any edit before it
  var late = null;          // markdown for the field that came while an input method composed in it
  var toText = false;       // the text takes the field's place once the markdown on its way is in the page
  var typedSince = false;   // you typed in the field since toText was set
  var placed = null;      // {spot, text, at}: the spot the caret was last put for, and where it went

  var tag = createEditingTag(ports.layer, ports.keys, { switchPlace: function () { switchPlace(); }, revert: revertScope, direct: direct });

  var markdown = createMarkdownField({
    typed: markdownTyped, composed: function () { if (late !== null) fieldTakes(late); textBack(); }, switchPlace: function () { switchPlace(); }, close: box.closeBox, step: box.stepScope
  });

  var asks = createAsks(ports.layer, ports.keys.modeKey, {
    inPlace: function (el) { return textEl === el; },
    element: function () { return elementFor(session.id); },
    attributes: function (changed) { setAttributes(session.id, changed); },
    label: function (text) { setLabel(session.id, text); },
    changed: syncEditing, close: box.closeBox, direct: direct
  });

  // ---- the mode ----

  // The mode: directive mode, where a page opens, or edit mode. In directive mode a click
  // opens the box on any scope, and the box's Edit ⌘\ switches to edit mode; in edit mode a click
  // on an editable scope edits it, and its tag's ✎ ⌘\ switches back (setDirecting).

  // Switch between edit mode and directive mode. The open box stays open on its element, the
  // same box session, so the directive in it and the edits made stay one Done. To directive
  // mode: the element leaves its editing state, its last edit saved, and the box shows beside
  // it, focus in the directive. To edit mode: the element goes into its editing state, as a
  // click would put it, and the box tucks out of sight; an element with no editing state
  // keeps its box in sight. The cursor rule is the one place the mode reaches the page: an
  // attribute on the html element.
  // spot: where a click landed (spotUnder), for the caret; with none, the caret goes to the spot
  // held (heldSpot): the click that opened it, or where the caret was as you left edit
  // mode. With neither, it goes at the end.
  function setDirecting(on, spot) {
    directing = on;
    document.documentElement.setAttribute('data-hrv-mode', on ? 'directive' : 'edit');
    if (view.box) {
      if (on) toDirecting();
      else toEditing(spot);
    }
    updateDocket();
  }

  function toDirecting() {
    heldSpot = caretSpot() || heldSpot;
    asks.commit();   // an image's or a label's field saves and goes
    if (markdown.inPage) markdown.leave();
    toText = false;
    finishText();
    queue.sendWaiting();   // the last edit goes out as the element leaves its editing state
    seatText();
    if (session.tucked) {
      session.tucked = false;
      view.tuck(false);
      syncMarker(session.id);
    }
    var el = elementFor(session.id), r = el && el.getBoundingClientRect();
    if (r && (r.bottom < 0 || r.top > window.innerHeight)) scrollToShow(el);
    view.positionBox();
    view.focusDirective();
    schedulePosition();
  }

  function direct() {
    setDirecting(true);
  }

  function toEditing(spot) {
    var id = session.id;
    if (!hasEditingState(id)) return;
    spot = spot || heldSpot;
    session.tucked = true;
    view.tuck(true);
    syncMarker(id);
    seatText();
    enter(id, spot);
    schedulePosition();
  }

  // ---- a box opens and closes ----

  // A box opens on the scope: the markdown field of an editable one is made, out of the page
  // still, and the tag goes in the layer. spot: the click that opened it. Markdown typed for it that
  // is on its way still is in the field, on its ground.
  function open(id, spot) {
    fieldTyped = queue.markdownPending(id);
    ground = (fieldTyped && queue.grounds[id]) || null;
    late = null;
    heldSpot = spot || null;
    markdown.open(!isScope(id) ? null : fieldTyped ? queue.edits[id] : copy.markdowns[id]);
    tag.open();
  }

  // The box closes: what you type goes out.
  function finish() {
    asks.commit();   // what the image's or label's field holds saves before Done
    finishText();
  }

  // The box is gone, and all that edits its element with it.
  function close() {
    markdown.close();
    toText = false;
    asks.dropAsk();
    tag.remove();
    heldSpot = null;
  }

  // The box's element goes into its editing state, the caret at the spot. A text that markdown on its
  // way will change isn't in place yet: its markdown goes in the page until it is.
  function enter(id, spot) {
    if (textEl) caretInText(spot);
    else if (isImage(id)) asks.askImage(elementFor(id));
    else if (isLabel(id)) asks.askLabel(elementFor(id));
    else {
      switchPlace(spot);
      if (markdown.inPage && isTextScope(id)) waitForText(true);
    }
  }

  // ---- markdown in the page ----
  // A scope's markdown edits in the page, where its element sits: ⌘/, or the key on the editing
  // tag, puts the open box's markdown field there. The element hides, and the field takes its
  // place, its size, and its font, and grows with the text. The box holds no field for it: out
  // of the page, the field is out of the document, and follows the text edited in place. ⌘/
  // again brings a text scope's text back in place, and the edit goes on; a scope that holds
  // blocks edits as markdown alone, so ⌘/ leaves it. Escape, ⌘↵, or a click away ends the
  // edit, and the element shows again, as the last save's answer made it. One editable scope
  // at a time: the rest of the page doesn't change. A row holds cells alone, so a cell's field
  // sits in a stand-in cell of the same tag and class, and the row keeps its count of cells. An
  // svg <text> can't hold the field: a label's text edits in a field over it (askLabel).

  // Where the box's element shows: the field, while it stands in for the element.
  function shownAs(id) {
    return markdown.inPage && id === session.id ? markdown.field : elementFor(id);
  }

  // spot: where the caret goes, for a click; with none, it stays at the words it was at.
  function switchPlace(spot) {
    if (!view.box || !markdown.field || directing) return;   // directive mode edits nothing
    spot = spot || caretSpot();
    if (markdown.inPage) {
      if (!isTextScope(session.id)) return;   // its blocks have no text to edit in place
      if (queue.pageBehind(session.id)) return waitForText(!toText);
      toText = false;
      markdown.leave();
    } else {
      if (!canGoInPage(session.id)) return;
      finishText();
      enterMarkdown();
    }
    settlePlace(spot);
  }

  function enterMarkdown() {
    markdown.enter(elementFor(session.id));
    seatInPage();
  }

  // The field came in the page, or left it: the caret goes to the spot in what you edit now.
  function settlePlace(spot) {
    var field = markdown.field;
    // The last edit goes out now, so the element, or the field that follows the text, shows it soon.
    queue.sendWaiting();
    seatText();
    fit(field);
    box.syncActions();
    if (textEl) caretInText(spot);
    else {
      field.focus({ preventScroll: true });
      caretInField(spot);
      // An edit of the text, or of an element inside it or around it, may be on its way still: the
      // field takes it when it answers.
      if (!fieldTyped) ground = { text: field.value, at: field.selectionEnd, spot: placed && placed.spot };
    }
    schedulePosition();
  }

  // The element on the page is from before the markdown on its way, its own or that of an element
  // inside it or around it, and an edit of its text would go over that markdown. So the text comes
  // back in place when the page has the markdown
  // (textBack). Until then the field stays, and what you type goes in it, and out at once.
  function waitForText(wanted) {
    toText = wanted;
    typedSince = false;
    if (wanted) queue.saveNow();
  }

  // A save is over: the text you asked for takes the field's place, unless more markdown waits. A
  // space you just typed ends no edit: the file would drop it, and the text would come without
  // it, so the field stays until the word after it. Markdown the server refused stays, to copy.
  function textBack() {
    if (!toText || !markdown.inPage || markdown.composing || queue.pageBehind(session.id)) return;
    var field = markdown.field;
    if ((session.refused && session.refused.markdown) || !isTextScope(session.id)) toText = false;
    else if (!typedSince || !/\s$/.test(field.value.slice(0, field.selectionEnd))) switchPlace();
  }

  // The field sits by its element, and the element hides. A save's answer and a swap put in a
  // new element, or move nodes around the field; this puts it back. typing: the field had the focus
  // (typingInField), which it loses when it leaves the page with an element around it.
  function seatInPage(typing) {
    if (!markdown.inPage) return;
    var el = elementFor(session.id);
    if (!el) return;
    markdown.seat(el, ((queue.spills[session.id] || {}).ids || []).map(elementFor));
    if (typing) markdown.field.focus({ preventScroll: true });
  }

  function typingInField() {
    return markdown.inPage && document.activeElement === markdown.field;
  }

  // You typed in the field. The page shows each edit when the server answers the save; blank
  // markdown is not applied. A save can give the scope a new ID, so this reads session.id.
  function markdownTyped(text) {
    schedulePosition();
    box.syncActions();
    fieldTyped = typedSince = true;
    if (text.replace(SPACE, '') === '') return;
    var said = late === null ? { text: text, ground: ground } : rebase(ground, text, late);
    queue.addMarkdown(session.id, said.text, said.ground);
    if (session.refused && session.refused.markdown) return view.status('not saved');
    scheduleSave('markdown', session.id);
    if (toText) queue.sendWaiting();
  }

  // The field's save landed: what you type from here stands on it.
  function fieldSaved(text) {
    if (!markdown.field || late !== null) return;
    if (markdown.field.value === text) fieldTyped = false;
    ground = groundOf(text);
  }

  // A save before what you type in the field answered, of the text in place or of an element inside
  // it or around it: the field takes the markdown it made. What you typed
  // in the field since stays, and the caret stays at the same words.
  function fieldTakes(markdownNow) {
    var field = markdown.field;
    if (!field || (fieldTyped && !ground)) return;
    if (markdown.composing) {
      late = markdownNow;
      return;
    }
    late = null;
    if (fieldTyped) {
      var both = rebase(ground, field.value, markdownNow);
      var from = both.moved(field.selectionStart), to = both.moved(field.selectionEnd);
      ground = both.ground;
      field.value = both.text;   // a new value sends the caret to the end
      if (markdown.inPage) field.setSelectionRange(from, to);
    } else {
      var spot = markdown.inPage ? caretSpot() : null;
      field.value = markdownNow;
      if (markdown.inPage) caretInField(spot);
      ground = { text: markdownNow, at: field.selectionEnd, spot: spot };
    }
    fit(field);
    box.syncActions();
  }

  // ---- the editing tag ----

  function syncEditing() {
    if (!view.box) return;
    tag.sync({
      id: session.id, directing: directing, inPage: markdown.inPage,
      text: !!textEl || (asks.asking && isLabel(session.id)),
      switches: !!markdown.field && (markdown.inPage ? isTextScope(session.id) : !asks.asking && canGoInPage(session.id)),
      changed: !!markdown.field && typeof copy.committed[session.id] === 'string' && markdown.field.value !== copy.committed[session.id]
    });
    schedulePosition();
  }

  // Put back the scope's markdown at its last commit. In the page, it types over the field, so
  // ⌘Z takes it back. With the text in place, the field out of the document saves it, and stands in
  // for the text until the page shows the commit's words: what you type meanwhile goes on those.
  function revertScope() {
    if (!view.box || !markdown.field) return;
    var field = markdown.field;
    ground = late = null;   // the commit's markdown takes the place of an edit still on its way
    if (markdown.inPage) revert(field, session.id);
    else {
      var spot = caretSpot();
      setField(field, copy.committed[session.id]);
      queue.markReverted(session.id);
      if (!textEl || !queue.markdownPending(session.id)) return;   // refused, it doesn't save
      enterMarkdown();   // no finishText: the lines typed in the text go
      settlePlace(spot);
      waitForText(true);
    }
  }

  function positionTag() {
    tag.position(view.box ? shownAs(session.id) : null);
  }

  // Put back the scope's markdown at the last commit. Typing over it saves; mark that save.
  function revert(textArea, id) {
    typeOver(textArea, copy.committed[id]);
    queue.markReverted(id);
  }

  // ---- text in place ----
  // With the box open on a text scope, its text edits where it sits: the element is
  // contenteditable="plaintext-only", so the browser keeps the caret, selection, undo,
  // spellcheck, and IME, pastes plain text, and leaves the inline markup alone. In edit mode the
  // click opens the box tucked away and puts the caret where it landed (openBox in box.mjs); the
  // tag's ✎ ⌘\ shows the box in directive mode. Directive mode edits nothing: the
  // box shows, the directive takes focus, and the text stays as it was; a second click on it
  // switches to edit mode, the caret where it landed. A click in text in place moves the
  // caret, and the box stays. Each edit saves the element's inner HTML (an html PUT),
  // which the server cleans (domain/html-edits.mjs). Enter adds a line in a p, which becomes a
  // paragraph when the edit is complete (finishText), and in a pre; nowhere else. ⌘/ puts
  // the markdown in the page in its place, as for any scope, and ⌘/ again brings the text back.
  // Escape and ⌘↵ close the box. One element at a time: the rest of the page doesn't change.

  // The box's element is in place when it is a text scope, its markdown isn't in the page, and no
  // markdown on its way will change it. An element that leaves place takes the answer its last save held.
  function seatText() {
    var want = view.box && !directing && !markdown.inPage && !queue.splitting[session.id] && !queue.pageBehind(session.id) && isTextScope(session.id) ? elementFor(session.id) : null;
    if (textEl && textEl !== want) {
      textEl.removeAttribute('contenteditable');
      asks.dropLinkAsk();
    }
    textEl = want;
    if (want && want.getAttribute('contenteditable') !== 'plaintext-only') {
      if (want.localName !== 'pre') collapseSpace(want);
      want.setAttribute('contenteditable', 'plaintext-only');
    }
    ports.takeHeld();
    syncEditing();
  }

  function inText(node) {
    return !!textEl && node instanceof Node && textEl.contains(node);
  }

  // The document's input event.
  function textInput(e) {
    if (!inText(e.target)) return;
    schedulePosition();
    // Blank text is no save: to empty a scope, edit its markdown.
    if (textEl.textContent.replace(SPACE, '').replace(/ /g, '') === '' && !textEl.querySelector('img')) return;
    queue.htmls[session.id] = draftHtml(textEl);
    fieldTyped = false;
    if (session.refused && session.refused.markdown) return view.status('not saved');
    scheduleSave('html', session.id);
  }

  function finishText() {
    if (!textEl || !view.box || textEl !== elementFor(session.id) || textEl.localName !== 'p') return;
    if (textEl.textContent.indexOf('\n') < 0 || (session.refused && session.refused.markdown)) return;
    if (!/\S/.test(textEl.textContent) && !textEl.querySelector('img')) return;
    queue.htmls[session.id] = textEl.innerHTML;
    queue.splitting[session.id] = true;
    scheduleSave('html', session.id);
  }

  // plaintext-only gives Enter as insertLineBreak. A heading, an item, or a cell takes no new
  // line for now. Formatting is ours (markText): formatBold and formatItalic, should a browser
  // send them, mark the text, and every other format* is refused.
  function beforeInput(e) {
    if (!inText(e.target)) return;
    if (/^format/.test(e.inputType)) {
      e.preventDefault();
      if (MARK_INPUTS[e.inputType]) markText(textEl, MARK_INPUTS[e.inputType]);
      return;
    }
    if (takesLines(textEl)) return;
    if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') e.preventDefault();
  }

  // A key in the text. main.mjs hears it in the capture phase, so the page's own shortcuts don't
  // hear keys typed in the text, as they don't hear the box's.
  function textKey(e) {
    if (!inText(e.target)) return;
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      box.closeBox('key');
    } else if (isPlaceKey(e)) {
      e.preventDefault();
      switchPlace();
    } else if (stepKey(e)) {
      e.preventDefault();
      box.stepScope(stepKey(e));
    } else if (markKey(e)) {
      e.preventDefault();
      markText(textEl, markKey(e));
    } else if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      if (textEl.localName === 'a') askHostLink();
      else askLink();
    } else if (e.key === 'Enter' && !takesLines(textEl)) {
      e.preventDefault();
    }
  }

  // ⌘K links the selected text: a field under the text asks for the address. Enter wraps the
  // selection in <a href>; in a link already, the field holds its address, Enter changes it, and
  // an empty one takes the link off. A link takes text from one parent: a selection across a
  // mark's edge makes none.
  function askLink() {
    var el = textEl, at = selectionIn(el);
    if (!at || at.collapsed) return;
    var link = linkAround(el, at);
    asks.askLink(el, link ? link.getAttribute('href') || '' : '',
      function (href) { linkText(el, href, at); }, function () { selectKept(el, at); });
  }

  // ⌘K in a link that is a text scope of its own: the field asks for the link's own address.
  // Enter sets it (an attributes save); an empty one changes nothing, as the link is the scope.
  function askHostLink() {
    var el = textEl;
    asks.askLink(el, el.getAttribute('href') || '', function (href) {
      if (!href || href === el.getAttribute('href')) return;
      el.setAttribute('href', href);
      setAttributes(el.getAttribute('data-hrv'), { href: href });
    }, function () {});
  }

  // An attributes save: an image's alt and src, or a link's href.
  function setAttributes(id, changed) {
    queue.addAttributes(id, changed);
    if (session.refused && session.refused.markdown) return view.status('not saved');
    scheduleSave('attributes', id);
  }

  // An svg label's words: an html PUT, escaped, as text edited in place saves.
  function setLabel(id, text) {
    queue.htmls[id] = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (session.refused && session.refused.markdown) return view.status('not saved');
    scheduleSave('html', id);
  }

  // ---- the caret's spot ----
  // A spot is a place in a text: {text, at, markdown}, where text is an element's text as the
  // page has it or a scope's markdown, and at is an offset in it. The caret keeps its spot when
  // the text under it changes: a click opens markdown in the page, ⌘/ switches, a save's answer
  // comes. The two texts share their words, so the caret goes to the same word in the other one,
  // as far into it.

  // The caret's spot in what you edit: the field in the page, or the text in place. A caret
  // that hasn't moved since it was put keeps the spot it was put for: a text that waits for a
  // save's answer may lack the word you were at, and the answer brings it.
  function caretSpot() {
    var spot = null;
    if (markdown.inPage) {
      var field = markdown.field;
      spot = { text: field.value, at: field.selectionEnd, markdown: true };
    } else if (textEl) {
      var sel = window.getSelection && window.getSelection();
      spot = sel && sel.focusNode ? spotOf(textEl, sel.focusNode, sel.focusOffset) : null;
    }
    return spot && placed && placed.text === spot.text && placed.at === spot.at ? placed.spot : spot;
  }

  function caretInField(spot) {
    var field = markdown.field;
    var at = offsetIn(spot, field.value, true);
    field.setSelectionRange(at, at);
    placed = spot && { spot: spot, text: field.value, at: at };
  }

  function caretInText(spot) {
    var runs = textRuns(textEl), text = textOf(runs);
    var at = offsetIn(spot, text, false);
    placed = spot && { spot: spot, text: text, at: at };
    var run = runs.filter(function (r) { return at >= r.start && at <= r.end; })[0];
    var sel = window.getSelection && window.getSelection();
    if (at === text.length || !run || !sel) return caretAtEnd(textEl);
    textEl.focus({ preventScroll: true });
    sel.collapse(run.node, at - run.start);
  }

  return {
    get directing() { return directing; },
    get textEl() { return textEl; },
    get inPage() { return markdown.inPage; },
    setDirecting, open, finish, close, enter, shownAs, switchPlace, seatInPage, typingInField, syncEditing, positionTag,
    seatText, inText, textInput, beforeInput, textKey, caretSpot, caretInText, fieldSaved, fieldTakes, textBack,
  };
}
