# Yaks from a cloud session

`yx` isn't installed in the cloud container where these came up, so they wait here. Move them into `yx` (the human yak at the bottom), then delete this file.

The prototype page these come from: https://claude.ai/artifact/JmdoigK3HLdwNuXReVQrFx. It shows the "Text you can edit" section of SCOPES-DESIGN.html edited four ways, next to the HTML the browser writes.

## Edit text in place, instead of markdown in a box

`@mountain:ergonomics` `@mountain:fidelity`

Make editing a scope's text happen on the page itself. Start with `contenteditable="plaintext-only"`: the browser handles caret, selection, undo, spellcheck, IME and plain paste, and leaves the structure alone, so it can't produce bad HTML. Add rich edits one at a time through `beforeinput`. In-place editing takes nothing out of the DOM, so attributes, svg, and inner IDs stay where they are, and link pairing and stand-ins have nothing to do.

Children:

- **Save protocol carries HTML.** A PUT sends the scope's edited HTML instead of markdown. The server parses it, runs it through the formatter as an allowlist (b→strong, i→em, div→p, drop `style` and bare spans, retire duplicate IDs, collapse stray `&nbsp;`), and writes. This is a backstop for correctness, not for security: IME composition can't be cancelled, and browser quirks get through. Touches `client.js`, `server.mjs`, `domain/revision.mjs`. Update OVERVIEW.html, since it changes the architecture.
- **Plaintext-only editing of text scopes.** Paragraphs, headings, list items, table cells, and `pre` (where it keeps the highlighting spans). In the prototype, words-only edits came out clean every time.
- **Rich edits through beforeinput.** ⌘B/⌘I write `<strong>`/`<em>` through `execCommand('insertHTML')`, which keeps native undo. Enter makes a new paragraph or list item with no copied `data-hrv`. Set `defaultParagraphSeparator` to `p`. Paste becomes plain text. Refuse every other `format*` input type. ⌘K for a link.
- **Click is a caret; the pencil opens the directive.** Clicking a block puts a caret in it, and the html-revisor pencil pops up at its edge. Clicking the pencil opens the directive box.
- **Directives still reach every scope.** Editing takes over clicks on text only. A click on anything that isn't editable text (a rect, a line, the svg's background, a block's margin) opens its directive box as today, so a whole SVG or one shape takes a directive in either mode. The pencil and the box offer a step up to the enclosing scope (label, then its g, then the svg, then the section), so you can widen a directive from wherever you clicked. Jess: "I totally need that step-up control." Prototyped in experiment 5 as a bar: what you hit, then each scope that holds it, each outlined on hover.
- **Hotkey for review mode.** Review mode (`setReviewing` in `client.js`, switched today by clicking the docket) becomes directive mode: a click opens a directive box, as now. With review off, a click is a caret. Add a hotkey to switch, like comment mode in claude.ai artifacts. Open question for Jess: which mode is the default?
- **Switch a block between in place and markdown.** ⌘/ (or a button above the focused block) turns that one block into its markdown, right where it sits, and back again. This covers structural edits bigger than the rich edits do. Prototyped as experiment 6.
- **Scopes contenteditable can't reach.** SVG `<text>`: an input positioned over the label, at its scaled font size and `text-anchor` (prototyped as experiment 5; Jess: "super important"). Images: a popover for alt and src. Links: a popover for href, while the text edits in place.

## Directives on a phrase

`@mountain:ergonomics`

Select some words, and the pencil appears on the selection. The directive wraps them in a bare `<span>` (already a scope, edited as its content, its tag kept), which the formatter gives an ID, with the `<!-- @AI: ... -->` beside it as for any scope. That way the agent sees exactly which words are meant.

- `cleanup.mjs` unwraps a bare span that held only a directive.
- A selection that crosses element boundaries snaps outward to a whole run, or falls back to the block.
- Hover marks work on the phrase as they do on a block.
- Record the decision in SCOPES-DESIGN.html's Decided table.

## 👩🏽‍🦱 Move these yaks into yx

Add the yaks above with `yx add`, including their mountain tags, then delete TODO.md. Consider installing `yx` in the cloud environment's setup script so cloud sessions can use it directly.
