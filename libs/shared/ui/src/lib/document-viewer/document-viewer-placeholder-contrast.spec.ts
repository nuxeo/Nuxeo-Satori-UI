/**
 * NXSAT-941 (D3) — "Preview not available" and the file type under it, on the document page of a
 * file with nothing to show. Both were hard-coded greys (#999 and #bbb) on the stage's fixed
 * #fafafa, about 2.7:1 and 1.9:1 in every theme. Text needs 4.5:1 (WCAG 1.4.3).
 *
 * The stage stays light in every theme, so the placeholder uses the same muted token as the other
 * text on light surfaces here (`--document-viewer-muted-on-light-surface`). This spec resolves the
 * colour each rule uses and measures it against the stage's background, so a new grey fails here
 * whatever token or literal it is written as.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const scss = readFileSync(join(import.meta.dirname, 'document-viewer.component.scss'), 'utf8');

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/** The declarations of the first rule whose selector is exactly `selector`, nested rules left out. */
function ownDeclarations(source: string, selector: string): string {
  const clean = stripComments(source);
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = clean.search(new RegExp(`(^|[\\s}])${escaped}\\s*\\{`));
  if (start < 0) throw new Error(`no ${selector} rule`);
  let depth = 0;
  let own = '';
  for (let i = clean.indexOf('{', start); i < clean.length; i++) {
    const c = clean[i];
    if (c === '{') {
      depth++;
      if (depth === 1) continue;
    } else if (c === '}') {
      depth--;
      if (depth === 0) break;
      continue;
    }
    if (depth === 1) own += c;
  }
  // Drop what nested rules left behind (their selectors) by keeping declarations only.
  return own
    .split(';')
    .filter((d) => /^\s*[\w-]+\s*:/.test(d))
    .join(';');
}

function declaration(block: string, property: string): string {
  const value = block.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`))?.[1]?.trim();
  if (!value) throw new Error(`no ${property}`);
  return value;
}

/** A literal colour, or a `var()` resolved from the `:host` custom properties. */
function resolve(value: string): string {
  const name = value.match(/^var\(\s*--([\w-]+)/)?.[1];
  if (!name) return value;
  return declaration(ownDeclarations(scss, ':host'), `--${name}`);
}

function luminance(hex: string): number {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('DocumentViewerComponent — "Preview not available" contrast (NXSAT-941 D3)', () => {
  const stage = resolve(declaration(ownDeclarations(scss, '.viewer-content'), 'background'));

  it('measures against the stage the placeholder is drawn on', () => {
    // Load-bearing for the two checks below: they measure against this colour.
    expect(stage).toMatch(/^#[0-9a-f]{3,6}$/i);
    // The helper itself: the old greys fail on it.
    expect(contrast('#999', stage)).toBeLessThan(4.5);
    expect(contrast('#bbb', stage)).toBeLessThan(4.5);
  });

  it.each([
    ['"Preview not available"', '.viewer-placeholder'],
    ['the file type under it', '.mime-label'],
  ])('%s has at least 4.5:1 on the stage', (_label, selector) => {
    const colour = resolve(declaration(ownDeclarations(scss, selector), 'color'));
    expect(contrast(colour, stage), `${selector} ${colour} on ${stage}`).toBeGreaterThanOrEqual(
      4.5,
    );
  });
});
