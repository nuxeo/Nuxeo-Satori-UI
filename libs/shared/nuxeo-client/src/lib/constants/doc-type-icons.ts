export const DOC_TYPE_ICONS: Record<string, string> = {
  File: 'page',
  Note: 'notepad',
  Picture: 'image',
  Video: 'videocam',
  Audio: 'audio',
  Folder: 'folder',
  OrderedFolder: 'folder',
  Workspace: 'apps',
  WorkspaceRoot: 'processes',
  Domain: 'users',
  Collection: 'bookmark_filled',
  SectionRoot: 'book',
  Section: 'book',
  TemplateRoot: 'ui',
};

export function docTypeIcon(type: string): string {
  return DOC_TYPE_ICONS[type] ?? 'page';
}

/**
 * The Satori icon for a file by its extension (design prototype, file type icons): PDF, Word,
 * Excel, PowerPoint, images, video, audio, archives and text. Satori has an icon of its own for
 * each; the rest of an extension's group shares it.
 */
const FILE_ICON_BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'pdf',
  doc: 'word',
  docx: 'word',
  xls: 'excel',
  xlsx: 'excel',
  csv: 'excel',
  ppt: 'powerpoint',
  pptx: 'powerpoint',
  key: 'powerpoint',
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  gif: 'image',
  webp: 'image',
  tif: 'image',
  tiff: 'image',
  bmp: 'image',
  heic: 'image',
  mp4: 'video',
  mov: 'video',
  avi: 'video',
  mkv: 'video',
  webm: 'video',
  mp3: 'audio',
  wav: 'audio',
  aac: 'audio',
  flac: 'audio',
  m4a: 'audio',
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  tar: 'archive',
  gz: 'archive',
  txt: 'text',
  md: 'text',
  rtf: 'text',
};

/** What a file type with no Satori icon shows: a dashed page, in the error colour, on purpose. */
export const MISSING_FILE_ICON = 'missing' as const;

/**
 * The icon for a file name, from its extension: a Satori icon name, `MISSING_FILE_ICON` for an
 * extension Satori has no icon for, or `null` when the name has no extension to go by (the caller
 * then uses the document type's icon).
 */
export function fileExtensionIcon(name: string | null | undefined): string | null {
  const extension = /\.([A-Za-z0-9]{1,8})$/.exec(name?.trim() ?? '')?.[1]?.toLowerCase();
  if (!extension) return null;
  return FILE_ICON_BY_EXTENSION[extension] ?? MISSING_FILE_ICON;
}
