import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const button = id => html.match(new RegExp(`<button\\s+id="${id}"[\\s\\S]*?</button>`))?.[0];

test('movement buttons retain icons and shortcuts without visible key labels', () => {
  for (const [id, shortcut, icon] of [
    ['btn-left', 'ArrowLeft A', 'left'], ['btn-soft-drop', 'ArrowDown S', 'softDrop'],
    ['btn-right', 'ArrowRight D', 'right'],
  ]) {
    const markup = button(id);
    assert.ok(markup.includes(`aria-keyshortcuts="${shortcut}"`));
    assert.ok(markup.includes(`data-px-icon="${icon}"`));
    assert.ok(!markup.includes('ctrl-key'));
  }
});

test('action buttons and hold retain the right keyboard labels', () => {
  for (const [id, shortcut, label] of [
    ['btn-rotate', 'ArrowUp W X', '↑ ROT'], ['btn-hard-drop', 'Space', 'SPACE'],
  ]) {
    const markup = button(id);
    assert.ok(markup.includes(`aria-keyshortcuts="${shortcut}"`));
    assert.ok(markup.includes(`<span class="ctrl-key" aria-hidden="true">${label}</span>`));
  }
  assert.match(button('btn-hold'), /aria-keyshortcuts="C"/);
  assert.match(button('btn-hold'), /class="hold-key" aria-hidden="true">C/);
  assert.match(html, /<title>SANDTRIS<\/title>/);
});

test('key labels default hidden and are shown only at fine pointer desktop breakpoint', () => {
  assert.match(css, /\.ctrl-key,\s*\.hold-key\s*\{\s*display:\s*none/);
  const desktop = css.split('@media (min-width: 640px) and (hover: hover) and (pointer: fine)')[1];
  assert.match(desktop, /\.ctrl-key\s*\{\s*display:\s*block/);
  assert.match(desktop, /\.hold-key\s*\{\s*display:\s*inline/);
  assert.match(css, /width:\s*min\(100vw, 60dvh\)/);
});

test('game over presents final score, summary and replay button', () => {
  const gameover = html.split('id="overlay-gameover"')[1].split('<!--')[0];
  for (const id of ['final-score', 'final-best', 'final-clears', 'final-combo', 'new-best-tag', 'btn-restart']) {
    assert.ok(gameover.includes(`id="${id}"`), id);
  }
  assert.ok(gameover.indexOf('final-score') < gameover.indexOf('summary-box'));
  assert.match(css, /\.gameover-card\s*\{/);
});
