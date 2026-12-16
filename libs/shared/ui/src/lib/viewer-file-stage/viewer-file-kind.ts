import { mediaTypeEssence, type NuxeoDocument } from '@nuxeo/satori-platform/nuxeo-client';

/**
 * How the viewer's stage shows a file:
 *
 * - `pdf`: drawn in the browser with pdf.js; paged.
 * - `office`: Nuxeo converts it to PDF (the `pdf` rendition), drawn the same way; paged.
 * - `picture`, `video`, `audio`: the file itself, in an `img` or the browser's video or audio
 *   player; not paged.
 * - `text`: plain text (any `text/*` not named below), as written in a block; not paged.
 * - `data`: XML or JSON, as written in a block that keeps its lines; not paged.
 * - `markdown`: Markdown, rendered and sanitised; not paged.
 * - `html`: HTML, sanitised, in a frame that runs no script; not paged.
 * - `none`: nothing to show (no file, or a type the stage does not preview), so the fallback.
 *
 * The text kinds are the ones the document page showed from the file's text (`document-detail`
 * reads `text/*` and `application/json` with `blob.text()`), decided by type in the same order.
 */
export type ViewerFileKind =
  'pdf' | 'office' | 'picture' | 'video' | 'audio' | 'text' | 'data' | 'markdown' | 'html' | 'none';

/** The kinds the stage shows from the file's text rather than its bytes. */
export type ViewerTextKind = Extract<ViewerFileKind, 'text' | 'data' | 'markdown' | 'html'>;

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
export function viewerServedAs(type: string, kind: 'picture' | 'video' | 'audio'): boolean {
  const essence = mediaTypeEssence(type);
  const prefix = kind === 'picture' ? 'image/' : `${kind}/`;
  return essence.startsWith(prefix) || UNTYPED_MEDIA.has(essence);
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
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
  ['ogg', 'audio/ogg'],
  ['m4a', 'audio/mp4'],
  ['txt', 'text/plain'],
  ['log', 'text/plain'],
  ['csv', 'text/csv'],
  ['md', 'text/markdown'],
  ['markdown', 'text/markdown'],
  ['html', 'text/html'],
  ['htm', 'text/html'],
  ['xml', 'text/xml'],
  ['json', 'application/json'],
]);

/** Markdown's types: the registered one, and the two Nuxeo's mime registry and others record. */
const MARKDOWN_MIME_TYPES: ReadonlySet<string> = new Set([
  'text/markdown',
  'text/x-markdown',
  'text/x-web-markdown',
]);

/** How a text type shows, or `null` when it is not one the stage reads as text. */
function textKind(type: string): ViewerTextKind | null {
  if (MARKDOWN_MIME_TYPES.has(type)) return 'markdown';
  if (type === 'text/html') return 'html';
  if (type === 'text/xml' || type === 'application/xml' || type === 'application/json') {
    return 'data';
  }
  if (/^application\/[\w.+-]+\+(xml|json)$/.test(type)) return 'data';
  if (type.startsWith('text/')) return 'text';
  return null;
}

/**
 * Text larger than this is not previewed: 5 MB. Text is read whole, decoded into one string and
 * laid out in one block (or one sanitised frame), which the browser does on the main thread; past
 * this the page stalls for seconds and a download is the better offer. Checked against the size
 * the document declares before any fetch, and against what arrived before it is read. The value
 * is ours, not product's.
 */
export const VIEWER_TEXT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Files larger than this are not previewed: 100 MB. pdf.js draws pages on demand, but the whole
 * file is fetched first (through the authenticated client, as one blob) and held in memory twice
 * while the worker takes its copy; past this a download is the better offer than a minute's
 * spinner on a slow link. It applies to the main file of a PDF and of an Office document, whose
 * PDF is not known in advance. The value is ours, not product's.
 */
export const VIEWER_PDF_MAX_BYTES = 100 * 1024 * 1024;

/**
 * A picture, video or audio file larger than this is not previewed when its original is what would
 * be fetched: 100 MB, as for a PDF. The original comes through the authenticated client as one
 * blob, held whole in memory before it plays, so a 3 GB video with no transcoding, or a 400 MB
 * picture with no smaller view, would exhaust the tab. A Picture's views and a Video's
 * transcodings are fetched instead when they exist, and are not limited. The value is ours.
 */
export const VIEWER_MEDIA_MAX_BYTES = 100 * 1024 * 1024;

/** Whether the main file declares more bytes than the stage previews of an original medium. */
function originalTooLarge(file: Record<string, unknown> | null): boolean {
  return Number(file?.['length'] ?? 0) > VIEWER_MEDIA_MAX_BYTES;
}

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
 * {@link VIEWER_PDF_MAX_BYTES}, a text file over {@link VIEWER_TEXT_MAX_BYTES}, or a picture, video
 * or audio original over {@link VIEWER_MEDIA_MAX_BYTES} that would be fetched itself, is `none`. RTF
 * is `text/*` but stays `office`: it converts to PDF, as it did before text was shown.
 */
export function viewerFileKind(doc: NuxeoDocument): ViewerFileKind {
  const file = viewerMainFile(doc);
  if (doc.type === 'Picture' && (file || hasEntries(doc.properties?.['picture:views']))) {
    return viewerPictureXpath(doc) || !originalTooLarge(file) ? 'picture' : 'none';
  }
  if (doc.type === 'Video' && (file || hasEntries(doc.properties?.['vid:transcodedVideos']))) {
    return viewerVideoXpath(doc) || !originalTooLarge(file) ? 'video' : 'none';
  }
  if (!file) return 'none';
  const type = viewerMainFileType(file);
  const media = type.startsWith('image/')
    ? 'picture'
    : type.startsWith('video/')
      ? 'video'
      : type.startsWith('audio/')
        ? 'audio'
        : null;
  if (media) return originalTooLarge(file) ? 'none' : media;
  const length = Number(file['length'] ?? 0);
  const tooLarge = length > VIEWER_PDF_MAX_BYTES;
  if (type === 'application/pdf') return tooLarge ? 'none' : 'pdf';
  if (OFFICE_MIME_TYPES.has(type)) return tooLarge ? 'none' : 'office';
  const text = textKind(type);
  if (text) return length > VIEWER_TEXT_MAX_BYTES ? 'none' : text;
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
