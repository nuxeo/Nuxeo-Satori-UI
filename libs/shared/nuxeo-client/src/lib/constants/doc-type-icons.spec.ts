import { describe, expect, it } from 'vitest';

import {
  MISSING_FILE_ICON,
  docTypeIcon,
  documentFileIcon,
  fileExtensionIcon,
} from './doc-type-icons';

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

describe('documentFileIcon', () => {
  it('goes by the file’s own name for a file, as a picture, a video or a PDF is drawn', () => {
    expect(documentFileIcon({ type: 'File', title: 'Contract.pdf' })).toEqual({
      icon: 'pdf',
      missing: false,
    });
    expect(
      documentFileIcon({
        type: 'File',
        title: 'Shot',
        properties: { 'file:content': { name: 'shot.PNG' } },
      }),
    ).toEqual({ icon: 'image', missing: false });
    expect(documentFileIcon({ type: 'Video', title: 'Reveal.mp4' }).icon).toBe('video');
  });

  it('prefers the file’s name over a title with no extension', () => {
    const doc = {
      type: 'File',
      title: 'Quarterly numbers',
      properties: { 'file:content': { name: 'q3.xlsx' } },
    };
    expect(documentFileIcon(doc).icon).toBe('excel');
  });

  it('uses the document type’s own icon for a note, a collection and the like', () => {
    expect(documentFileIcon({ type: 'Note', title: 'Readme.pdf' })).toEqual({
      icon: 'notepad',
      missing: false,
    });
  });

  it('falls back to the type’s icon with no extension, and says when Satori has no icon for it', () => {
    expect(documentFileIcon({ type: 'File', title: 'Loose' })).toEqual({
      icon: 'page',
      missing: false,
    });
    expect(documentFileIcon({ type: 'File', title: 'Odd.xyz' })).toEqual({
      icon: 'page',
      missing: true,
    });
  });
});
