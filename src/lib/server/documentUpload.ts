const MiB = 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 10 * MiB;

export class InvalidDocumentForm extends Error {
  constructor(readonly status: 400 | 413) {
    super(status === 413 ? 'The upload is too large. Try a smaller file.' : 'Please send a valid document upload.');
  }
}

/** Bound the entire multipart body before parsing it, including optional fields. */
export async function readDocumentForm(request: Request, maxBytes: number): Promise<FormData> {
  const contentType = request.headers.get('content-type') || '';
  if (!/^multipart\/form-data\s*;/i.test(contentType) || !request.body) throw new InvalidDocumentForm(400);
  if (Number(request.headers.get('content-length')) > maxBytes) throw new InvalidDocumentForm(413);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw new InvalidDocumentForm(413);
      }
      chunks.push(value);
    }
    return await new Response(Buffer.concat(chunks, length), { headers: { 'content-type': contentType } }).formData();
  } catch (error) {
    if (error instanceof InvalidDocumentForm) throw error;
    throw new InvalidDocumentForm(400);
  } finally {
    reader.releaseLock();
  }
}

export function documentMatchesType(bytes: ArrayBuffer, mimeType: string): boolean {
  const header = Buffer.from(bytes, 0, Math.min(bytes.byteLength, 1024));
  switch (mimeType) {
    case 'application/pdf': return header.includes('%PDF-');
    case 'image/png': return header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'image/jpeg':
    case 'image/jpg': return header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    case 'image/webp': return header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP';
    default: return false;
  }
}
