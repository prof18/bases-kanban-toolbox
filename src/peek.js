import { cardContext } from './move.js';

// A plain click or tap on a card opens its note in a popup instead of replacing
// the board in its tab. The popup hosts Obsidian's editable note embed, the one
// Canvas uses for file cards: inline title, properties and live preview.
// Links inside a card and modifier clicks keep the native behaviour.
export function embedFactory(app) {
  const factory = app?.embedRegistry?.embedByExtension?.md;
  return typeof factory === 'function' ? factory : null;
}
// Same rule as native: a click that ends a text selection inside the element does nothing.
function hasSelection(el) {
  const selection = el.ownerDocument?.defaultView?.getSelection?.();
  for (let i = 0; i < (selection?.rangeCount || 0); i++) {
    const range = selection.getRangeAt(i);
    if (!range.collapsed && (el.contains(range.startContainer) || el.contains(range.endContainer))) return true;
  }
  return false;
}
export function peekTarget(event, views, app) {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return null;
  const target = event.target;
  if (!target?.closest || target.closest('a, input, textarea, [contenteditable="true"]')) return null;
  const context = cardContext(views, target);
  if (!context || context.entry.file?.extension !== 'md' || !embedFactory(app)) return null;
  return hasSelection(target.closest('.bases-kanban-card')) ? null : context;
}

// Parts of a rendered note that handle their own taps.
const NOTE_CONTROLS = 'a, button, input, select, textarea, summary, audio, video, img, .clickable-icon, .interactive-child, [contenteditable="true"], .inline-title, .metadata-container, .collapse-indicator, .callout.is-collapsible > .callout-title';

export function createCardModal(Modal, setIcon, isMobile) {
  return class CardModal extends Modal {
    constructor(app, file, onClosed = () => {}) { super(app); this.file = file; this.embed = null; this.onClosed = onClosed; }
    onOpen() {
      this.modalEl.addClass('bkt-card-modal');
      const actions = this.contentEl.createDiv('bkt-card-actions');
      const open = actions.createEl('button', { cls: 'bkt-card-open', attr: { 'aria-label': 'Open note' } });
      setIcon(open.createSpan(), 'lucide-file-input');
      open.createSpan({ text: 'Open note' });
      open.addEventListener('click', () => {
        const path = this.file.path;
        this.close();
        // Same as a native card click; Back returns to the board where it was.
        void this.app.workspace.openLinkText(path, '', false);
      });
      const host = this.contentEl.createDiv('bkt-card-note markdown-embed');
      const embed = this.embed = embedFactory(this.app)({ app: this.app, containerEl: host, state: {} }, this.file, '');
      embed.editable = true;
      embed.load();
      const loaded = Promise.resolve(embed.loadFile());
      if (typeof embed.showEditor !== 'function') return;
      if (!isMobile) {
        void loaded.then(() => { if (this.embed === embed) embed.showEditor(); });
        return;
      }
      // showEditor always focuses, which raises the keyboard, so on mobile the
      // note stays rendered until a tap starts editing at that point.
      host.addEventListener('click', event => {
        if (embed.editMode || event.defaultPrevented || event.target.closest(NOTE_CONTROLS) || hasSelection(host)) return;
        embed.showEditor({ x: event.clientX, y: event.clientY });
      });
    }
    // With Vim key bindings, Esc first returns the editor to normal mode; the next Esc closes the popup.
    onEscapeKey(event) {
      const editor = this.embed?.editMode?.editor, vim = editor?.cm?.cm?.state?.vim;
      if (vim && (vim.mode || 'normal') !== 'normal' && editor.hasFocus()) return;
      super.onEscapeKey(event);
    }
    onClose() {
      const embed = this.embed;
      this.embed = null;
      if (embed) {
        // Writes pending edits now instead of after the save debounce.
        if (embed.editMode && typeof embed.destroyEditor === 'function') embed.destroyEditor(true);
        embed.unload();
      }
      this.contentEl.empty();
      this.onClosed(this);
    }
  };
}
