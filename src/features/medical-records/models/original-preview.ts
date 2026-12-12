/**
 * What can be shown of an original file inside the review screen.
 *
 * Images are embedded: the site's Content-Security-Policy already allows `img-src blob:`.
 * PDFs are NOT embedded: the site sends `X-Frame-Options: DENY` and a policy without `frame-src`, so a PDF in an
 * iframe is expected to render blank. PDFs keep the "open in a new tab at the cited page" button.
 */
export type PreviewKind = 'image' | 'pdf';

const IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg']);

/** From the content type the server sent. Anything not on the list is never embedded. */
export function previewKindForMime(mimeType: string): PreviewKind | null {
  const type = (mimeType.split(';')[0] ?? '').trim().toLowerCase();
  if (type === 'application/pdf') return 'pdf';
  return IMAGE_MIME_TYPES.has(type) ? 'image' : null;
}

/** From the file name, to decide whether to offer the viewer BEFORE downloading anything. */
export function previewKindForFileName(fileName: string): PreviewKind | null {
  const extension = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1]?.toLowerCase();
  if (extension === 'pdf') return 'pdf';
  if (extension === 'png' || extension === 'jpg' || extension === 'jpeg') return 'image';
  return null;
}

export function canEmbedOriginal(kind: PreviewKind | null): boolean {
  return kind === 'image';
}
