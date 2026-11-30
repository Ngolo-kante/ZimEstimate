import { describe, expect, it } from 'vitest';
import { documentMatchesType, readDocumentForm } from './documentUpload';

const bytes = (text: string) => new TextEncoder().encode(text).buffer;

describe('AI document intake', () => {
  it('recognizes document bytes and accepts a matching upload', async () => {
    const pdf = bytes('%PDF-1.7\n');
    expect(documentMatchesType(pdf, 'application/pdf')).toBe(true);
    expect(documentMatchesType(pdf, 'image/jpeg')).toBe(false);
    const form = new FormData();
    form.set('file', new File([pdf], 'plan.pdf', { type: 'application/pdf' }));
    const request = new Request('http://localhost/upload', { method: 'POST', body: form });
    const accepted = await readDocumentForm(request, 1024);
    expect(accepted.get('file')).toEqual(expect.objectContaining({ name: 'plan.pdf', type: 'application/pdf' }));
  });

  it('caps all multipart fields even when the client omits the length', async () => {
    const form = new FormData();
    form.set('optional', 'a'.repeat(2048));
    const request = new Request('http://localhost/upload', { method: 'POST', body: form });
    expect(request.headers.has('content-length')).toBe(false);
    await expect(readDocumentForm(request, 1024)).rejects.toMatchObject({ status: 413 });
  });
});
