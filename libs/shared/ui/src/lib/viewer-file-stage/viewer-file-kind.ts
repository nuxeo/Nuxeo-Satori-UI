import { mediaTypeEssence, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

/**
 * How the viewer's stage shows a file:
 *
 * - `pdf`: drawn in the browser with pdf.js; paged.
 * - `office`: Nuxeo converts it to PDF (the `pdf` rendition), drawn the same way; paged.
 * - `picture`, `video`: the file itself, in an `img` or the browser's video player; not paged.
 * - `none`: nothing to show (no file, or a type the stage does not preview), so the fallback.
 */
export type ViewerFileKind = 'pdf' | 'office' | 'picture' | 'video' | 'none';

/** What a server sends for bytes it gives no type: they say nothing against the file's kind. */
const UNTYPED_MEDIA: ReadonlySet<string> = new Set([
  '',
  'application/octet-stream',
  'binary/octet-stream',
]);

/**
 * Whether bytes served as `type` may be shown, or printed, as a picture or video the document is
 * already known as: served as that kind, or served with no type. The `img` and the player decode by
 * the bytes, so untyped bytes that are not one fail to decode; any other explicit type is refused.
 */
export function viewerServedAs(type: string, kind: 'picture' | 'video'): boolean {
  const essence = mediaTypeEssence(type);
  return essence.startsWith(kind === 'picture' ? 'image/' : 'video/') || UNTYPED_MEDIA.has(essence);
}

/**
 * The Office and office-like types the `pdf` rendition converts (LibreOffice's `any2pdf`): Word,
 * Excel, PowerPoint, OpenDocument and RTF. Plain text, CSV and HTML convert too, but they are not
 * Office documents, and product asked for Office.
 */
const OFFICE_MIME_TYPES: ReadonlySet<string> = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  'application/vnd.ms-word.document.macroenabled.12',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.template',
  'application/vnd.ms-excel.sheet.macroenabled.12',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  'application/vnd.openxmlformats-officedocument.presentationml.template',
  'application/vnd.ms-powerpoint.presentation.macroenabled.12',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/rtf',
  'text/rtf',
]);

/** The type by file extension, for a main file Nuxeo recorded without a mime type. */
const MIME_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
  ['pdf', 'application/pdf'],
  ['doc', 'application/msword'],
  ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['xls', 'application/vnd.ms-excel'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['ppt', 'application/vnd.ms-powerpoint'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['odt', 'application/vnd.oasis.opendocument.text'],
  ['ods', 'application/vnd.oasis.opendocument.spreadsheet'],
  ['odp', 'application/vnd.oasis.opendocument.presentation'],
  ['rtf', 'application/rtf'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['png', 'image/png'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
]);

/**
 * Files larger than this are not previewed: 100 MB. pdf.js draws pages on demand, but the whole
 * file is fetched first (through the authenticated client, as one blob) and held in memory twice
 * while the worker takes its copy; past this a download is the better offer than a minute's
 * spinner on a slow link. It applies to the main file of a PDF and of an Office document, whose
 * PDF is not known in advance. The value is ours, not product's.
 */
export const VIEWER_PDF_MAX_BYTES = 100 * 1024 * 1024;

/** The main file's metadata, `file:content`, or `null` when the document has none. */
export function viewerMainFile(doc: NuxeoDocument): Record<string, unknown> | null {
  const content = doc.properties?.['file:content'];
  if (!content || typeof content !== 'object') return null;
  const file = content as Record<string, unknown>;
  const hasBytes =
    Number(file['length'] ?? 0) > 0 ||
    Boolean(file['digest']) ||
    Boolean(file['data']) ||
    (typeof file['name'] === 'string' && file['name'].length > 0);
  return hasBytes ? file : null;
}

/** The main file's mime type: as Nuxeo recorded it, else from its extension, else blank. */
export function viewerMainFileType(file: Record<string, unknown>): string {
  const recorded = mediaTypeEssence(file['mime-type'] as string | undefined);
  if (recorded && recorded !== 'application/octet-stream') return recorded;
  const name = typeof file['name'] === 'string' ? file['name'] : '';
  const dot = name.lastIndexOf('.');
  return dot >= 0
    ? (MIME_BY_EXTENSION.get(name.slice(dot + 1).toLowerCase()) ?? recorded)
    : recorded;
}

function hasEntries(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

/**
 * How the stage shows `doc`. A Picture is shown from its views even without a main file, and a
 * Video from its transcodings; otherwise the main file's type decides. A PDF or Office file over
 * {@link VIEWER_PDF_MAX_BYTES} is `none`.
 */
export function viewerFileKind(doc: NuxeoDocument): ViewerFileKind {
  const file = viewerMainFile(doc);
  if (doc.type === 'Picture' && (file || hasEntries(doc.properties?.['picture:views']))) {
    return 'picture';
  }
  if (doc.type === 'Video' && (file || hasEntries(doc.properties?.['vid:transcodedVideos']))) {
    return 'video';
  }
  if (!file) return 'none';
  const type = viewerMainFileType(file);
  if (type.startsWith('image/')) return 'picture';
  if (type.startsWith('video/')) return 'video';
  const tooLarge = Number(file['length'] ?? 0) > VIEWER_PDF_MAX_BYTES;
  if (type === 'application/pdf') return tooLarge ? 'none' : 'pdf';
  if (OFFICE_MIME_TYPES.has(type)) return tooLarge ? 'none' : 'office';
  return 'none';
}

/** The views a Picture is best shown from, largest a browser handles well first. */
const PICTURE_VIEW_PREFERENCE = ['FullHD', 'Medium', 'Small'];

/**
 * The `xpath` of the blob to show for a picture: its FullHD view (else Medium, else Small), which
 * Nuxeo generates as JPEG, or `null` to show the main file. The original may be a TIFF or a RAW
 * the browser cannot draw, or tens of megabytes.
 */
export function viewerPictureXpath(doc: NuxeoDocument): string | null {
  const views = doc.properties?.['picture:views'];
  if (!Array.isArray(views)) return null;
  for (const title of PICTURE_VIEW_PREFERENCE) {
    const at = views.findIndex(
      (view) => (view as Record<string, unknown> | null)?.['title'] === title,
    );
    if (at >= 0 && (views[at] as Record<string, unknown>)['content']) {
      return `picture:views/${at}/content`;
    }
  }
  return null;
}

/**
 * The `xpath` of the transcoding to play, MP4 before any other video type, or `null` to play the
 * main file. Nuxeo transcodes only a Video document, and only with ffmpeg installed.
 */
export function viewerVideoXpath(doc: NuxeoDocument): string | null {
  const transcoded = doc.properties?.['vid:transcodedVideos'];
  if (!Array.isArray(transcoded)) return null;
  let fallback: string | null = null;
  for (let at = 0; at < transcoded.length; at += 1) {
    const content = (transcoded[at] as Record<string, unknown> | null)?.['content'] as
      Record<string, unknown> | undefined;
    const type = mediaTypeEssence(content?.['mime-type'] as string | undefined);
    if (!type.startsWith('video/')) continue;
    const xpath = `vid:transcodedVideos/${at}/content`;
    if (type === 'video/mp4') return xpath;
    fallback ??= xpath;
  }
  return fallback;
}
