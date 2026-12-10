import { describe, expect, it } from 'vitest';

import { MISSING_FILE_ICON, docTypeIcon, fileExtensionIcon } from './doc-type-icons';

describe('fileExtensionIcon', () => {
  it.each([
    ['report.pdf', 'pdf'],
    ['letter.doc', 'word'],
    ['letter.docx', 'word'],
    ['budget.xls', 'excel'],
    ['budget.xlsx', 'excel'],
    ['rows.csv', 'excel'],
    ['deck.ppt', 'powerpoint'],
    ['deck.pptx', 'powerpoint'],
    ['deck.key', 'powerpoint'],
    ['a.jpg', 'image'],
    ['a.jpeg', 'image'],
    ['a.png', 'image'],
    ['a.gif', 'image'],
    ['a.webp', 'image'],
    ['a.tif', 'image'],
    ['a.tiff', 'image'],
    ['a.bmp', 'image'],
    ['a.heic', 'image'],
    ['clip.mp4', 'video'],
    ['clip.mov', 'video'],
    ['clip.avi', 'video'],
    ['clip.mkv', 'video'],
    ['clip.webm', 'video'],
    ['song.mp3', 'audio'],
    ['song.wav', 'audio'],
    ['song.aac', 'audio'],
    ['song.flac', 'audio'],
    ['song.m4a', 'audio'],
    ['bundle.zip', 'archive'],
    ['bundle.rar', 'archive'],
    ['bundle.7z', 'archive'],
    ['bundle.tar', 'archive'],
    ['bundle.gz', 'archive'],
    ['notes.txt', 'text'],
    ['notes.md', 'text'],
    ['notes.rtf', 'text'],
  ])('maps %s to the %s icon', (name, icon) => {
    expect(fileExtensionIcon(name)).toBe(icon);
  });

  it('ignores the case of the extension and the spaces around the name', () => {
    expect(fileExtensionIcon('  REPORT.PDF ')).toBe('pdf');
    expect(fileExtensionIcon('Photo.JpEg')).toBe('image');
  });

  it('goes by the last extension only', () => {
    expect(fileExtensionIcon('backup.tar.gz')).toBe('archive');
    expect(fileExtensionIcon('report.pdf.exe')).toBe(MISSING_FILE_ICON);
  });

  it('says "missing" for an extension Satori has no icon for, so the gap shows', () => {
    expect(fileExtensionIcon('model.dwg')).toBe(MISSING_FILE_ICON);
    expect(fileExtensionIcon('data.parquet')).toBe(MISSING_FILE_ICON);
  });

  it('says nothing when there is no extension to go by, so the caller uses the type icon', () => {
    expect(fileExtensionIcon('Contract review')).toBeNull();
    expect(fileExtensionIcon('Dr. Smith')).toBeNull();
    expect(fileExtensionIcon('')).toBeNull();
    expect(fileExtensionIcon(null)).toBeNull();
    expect(fileExtensionIcon(undefined)).toBeNull();
    expect(docTypeIcon('File')).toBe('page');
  });
});
