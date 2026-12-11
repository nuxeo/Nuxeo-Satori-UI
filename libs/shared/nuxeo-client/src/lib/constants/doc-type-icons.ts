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

/** The document types that hold a file, whose icon follows the file's extension rather than the type. */
const FILE_DOCUMENT_TYPES: ReadonlySet<string> = new Set(['File', 'Picture', 'Video', 'Audio']);

/** What a document's icon is, and whether it is the placeholder for a file type Satori has no icon for. */
export interface DocumentFileIcon {
  readonly icon: string;
  /** The extension has no Satori icon: the caller may mark the gap, as the document list does. */
  readonly missing: boolean;
}

/**
 * The icon for a document that is not a container: by the file's extension where the type holds a
 * file (PDF, Word, images, video…), by the document type otherwise. The name is the file's own
 * (`file:content`), else the title. One answer for every list that draws files, so an Add items
 * picker and a document list show the same file the same way.
 */
export function documentFileIcon(doc: {
  readonly type: string;
  readonly title?: string;
  readonly properties?: Readonly<Record<string, unknown>> | null;
}): DocumentFileIcon {
  // Notes, collections and the like have an icon of their own; files and custom types go by name.
  if (!FILE_DOCUMENT_TYPES.has(doc.type) && doc.type in DOC_TYPE_ICONS) {
    return { icon: docTypeIcon(doc.type), missing: false };
  }
  const blob = doc.properties?.['file:content'];
  const blobName =
    typeof blob === 'object' && blob !== null ? (blob as { name?: unknown }).name : undefined;
  const byExtension = fileExtensionIcon(
    typeof blobName === 'string' && blobName ? blobName : doc.title,
  );
  if (byExtension && byExtension !== MISSING_FILE_ICON)
    return { icon: byExtension, missing: false };
  return { icon: docTypeIcon(doc.type), missing: byExtension === MISSING_FILE_ICON };
}
