/**
 * Type is a button beside the name and a funnel on its own column; the list draws one of them (the
 * column's above 520px, the name's once a narrow list drops the column). The hiding is a stylesheet
 * rule, and the funnel's own `display` sits further down the same file at one class of
 * specificity: a fallback rule of one class lost to it, and both Type controls showed at any width.
 * jsdom does not apply component styles or container queries, so this reads the rules themselves.
 */
import { ruleDeclarations } from '@agentic-ui/shared/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const scss = readFileSync(join(import.meta.dirname, 'document-list.component.scss'), 'utf8');
const FALLBACK = '.nxs-document-list__filter.nxs-document-list__filter--fallback';

describe('the name’s Type button is held back above 520px', () => {
  it('hides it with a rule that outranks the funnel’s own display', () => {
    const rule = ruleDeclarations(scss, [FALLBACK]);
    expect(rule, `a ${FALLBACK} rule`).not.toBeNull();
    expect(rule).toMatch(/display:\s*none/);
    // The funnel's own rule is a single class; the fallback must be more specific than that.
    expect(FALLBACK.split('.').length - 1).toBeGreaterThan(1);
    expect(ruleDeclarations(scss, ['.nxs-document-list__filter'])).toMatch(
      /display:\s*inline-flex/,
    );
  });

  it('shows it again once a narrow list drops the Type column', () => {
    const rule = ruleDeclarations(scss, ['@container nxs-doclist (max-width: 520px)', FALLBACK]);
    expect(rule, 'the fallback rule inside the 520px container query').not.toBeNull();
    expect(rule).toMatch(/display:\s*inline-flex/);
  });
});
