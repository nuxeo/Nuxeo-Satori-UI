import { describe, expect, it } from 'vitest';
import { isMarkdownNoteFormat, isSafeHttpUrl, renderNoteMarkdown } from './note-markdown';

describe('note-markdown', () => {
  it('isMarkdownNoteFormat identifies markdown mime type', () => {
    expect(isMarkdownNoteFormat('text/markdown')).toBe(true);
    expect(isMarkdownNoteFormat('text/html')).toBe(false);
  });

  it('isSafeHttpUrl allows only http and https', () => {
    expect(isSafeHttpUrl('https://example.com/a.png')).toBe(true);
    expect(isSafeHttpUrl('http://example.com')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('not a url')).toBe(false);
  });

  it('renderNoteMarkdown converts headings, emphasis, and lists', () => {
    const md = [
      '# H1 Heading',
      '## H2 Heading',
      'Some text here.',
      '**Some bold text.**',
      '*Some italics.*',
      'Some bullet points:',
      '* one',
      '* two',
      '* three',
    ].join('\n');

    const html = renderNoteMarkdown(md);

    expect(html).toContain('<h1>H1 Heading</h1>');
    expect(html).toContain('<h2>H2 Heading</h2>');
    expect(html).toContain('<strong>Some bold text.</strong>');
    expect(html).toContain('<em>Some italics.</em>');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<li>three</li>');
  });

  it('renderNoteMarkdown escapes HTML and rejects unsafe link protocols', () => {
    const html = renderNoteMarkdown('<script>alert(1)</script>\n\n[x](javascript:alert(1))');

    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('[x](javascript:alert(1))');
    expect(html).not.toContain('href="javascript:');
  });

  // The full-screen viewer renders Markdown files up to 5 MB on the main thread. Each pattern must
  // be linear: one that rescans the rest of the line from every `[` takes minutes on such a file.
  for (const [name, input] of [
    ['opening brackets', '['.repeat(200_000)],
    ['unclosed links', '[a]('.repeat(100_000)],
    ['links without a target', '[a] '.repeat(100_000)],
  ] as const) {
    it(`renderNoteMarkdown stays linear on ${name}`, () => {
      const started = performance.now();
      renderNoteMarkdown(input);
      expect(performance.now() - started).toBeLessThan(1000);
    });
  }

  it('renderNoteMarkdown links a target written with spaces around it, as it did', () => {
    const html = renderNoteMarkdown('[manual]( https://example.com/manual )');
    expect(html).toContain(
      '<a href="https://example.com/manual" target="_blank" rel="noopener noreferrer">manual</a>',
    );
  });

  it('renderNoteMarkdown stays linear on links padded with spaces', () => {
    const started = performance.now();
    renderNoteMarkdown('[a]( '.repeat(100_000));
    renderNoteMarkdown(`[a](${' '.repeat(400_000)}`);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('renderNoteMarkdown still links several links on one line', () => {
    const html = renderNoteMarkdown('[one](https://a.test/x) and [two](https://b.test/y?q=1)');
    expect(html).toContain(
      '<a href="https://a.test/x" target="_blank" rel="noopener noreferrer">one</a>',
    );
    expect(html).toContain(
      '<a href="https://b.test/y?q=1" target="_blank" rel="noopener noreferrer">two</a>',
    );
  });

  it('links to a URL with `&` in its query as written, escaped once', () => {
    const html = renderNoteMarkdown('[report](https://example.test/a?b=1&c=2)');
    const link = new DOMParser().parseFromString(html, 'text/html').querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://example.test/a?b=1&c=2');
    expect(html).toContain('href="https://example.test/a?b=1&amp;c=2"');
  });
});
