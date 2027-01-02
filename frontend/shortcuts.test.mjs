import assert from 'node:assert/strict';
import test from 'node:test';
import './testImports.mjs';

const { matchShortcutAction, shortcutHint, shortcutCheatSheet } = await import('./shortcuts.ts');

test('matchShortcutAction respects platform primary modifier', () => {
  // macOS uses Meta
  assert.equal(matchShortcutAction({ key: 'k', metaKey: true }, true), 'quickPalette');
  assert.equal(matchShortcutAction({ key: 'k', ctrlKey: true }, true), null);
  assert.equal(matchShortcutAction({ key: 'f', metaKey: true }, true), 'search');
  assert.equal(matchShortcutAction({ key: 'F', metaKey: true, shiftKey: true }, true), 'formatJson');
  assert.equal(matchShortcutAction({ key: 'M', metaKey: true, shiftKey: true }, true), 'focusMode');
  assert.equal(matchShortcutAction({ key: 'm', metaKey: true }, true), null);
  assert.equal(matchShortcutAction({ key: 'n', metaKey: true }, true), 'newConnection');
  assert.equal(matchShortcutAction({ key: 's', metaKey: true }, true), 'favorite');
  assert.equal(matchShortcutAction({ key: 'Enter', metaKey: true }, true), 'send');
  assert.equal(matchShortcutAction({ key: 'ArrowUp', altKey: true }, true), 'navPrev');
  assert.equal(matchShortcutAction({ key: 'ArrowDown', altKey: true }, true), 'navNext');

  // Windows / Linux use Ctrl
  assert.equal(matchShortcutAction({ key: 'k', ctrlKey: true }, false), 'quickPalette');
  assert.equal(matchShortcutAction({ key: 'k', metaKey: true }, false), null);
  assert.equal(matchShortcutAction({ key: 'F', ctrlKey: true, shiftKey: true }, false), 'formatJson');
  assert.equal(matchShortcutAction({ key: 'M', ctrlKey: true, shiftKey: true }, false), 'focusMode');
  assert.equal(matchShortcutAction({ key: 'M', metaKey: true, shiftKey: true }, false), null);
  assert.equal(matchShortcutAction({ key: 'Enter', ctrlKey: true }, false), 'send');
});

test('IME composition and held key repeat do not trigger send/business shortcuts', () => {
  assert.equal(matchShortcutAction({ key: 'Enter', metaKey: true, isComposing: true }, true), null);
  assert.equal(matchShortcutAction({ key: 'k', ctrlKey: true, keyCode: 229 }, false), null);
  assert.equal(matchShortcutAction({ key: 'M', metaKey: true, shiftKey: true, isComposing: true }, true), null);
  assert.equal(matchShortcutAction({ key: 'M', ctrlKey: true, shiftKey: true, keyCode: 229 }, false), null);
  assert.equal(matchShortcutAction({ key: 'M', ctrlKey: true, shiftKey: true, repeat: true }, false), null);
  assert.equal(matchShortcutAction({ key: 'Enter', metaKey: true, repeat: true }, true), null);
  assert.equal(matchShortcutAction({ key: 's', ctrlKey: true, repeat: true }, false), null);
  // Navigation allows key repeat
  assert.equal(matchShortcutAction({ key: 'ArrowDown', altKey: true, repeat: true }, false), 'navNext');
});

test('shortcut hints and cheat sheet render platform-specific labels', () => {
  assert.equal(shortcutHint('formatJson', true), '⌘ + ⇧ + F');
  assert.equal(shortcutHint('formatJson', false), 'Ctrl + Shift + F');
  assert.equal(shortcutHint('focusMode', true), '⌘ + ⇧ + M');
  assert.equal(shortcutHint('focusMode', false), 'Ctrl + Shift + M');
  assert.equal(shortcutHint('navPrev', true), '⌥ + ↑');
  assert.equal(shortcutHint('navNext', false), 'Alt + ↓');
  assert.equal(shortcutCheatSheet.length, 9);
});
