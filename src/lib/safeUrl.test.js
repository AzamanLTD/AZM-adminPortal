import { describe, expect, it } from 'vitest';
import { safeUrl } from './safeUrl';

describe('safeUrl: only a web address is ever linked, framed or drawn', () => {
  it('keeps an https or http address, as parsed', () => {
    expect(safeUrl('https://res.cloudinary.com/azaman/doc.pdf')).toBe('https://res.cloudinary.com/azaman/doc.pdf');
    expect(safeUrl('http://example.com/a b.jpg')).toBe('http://example.com/a%20b.jpg');
    expect(safeUrl('HTTPS://Example.com/x.pdf')).toBe('https://example.com/x.pdf');
    expect(safeUrl('  https://example.com/x  ')).toBe('https://example.com/x');
  });

  it('refuses a script scheme, however it is written', () => {
    expect(safeUrl('javascript:alert(1)//x.pdf')).toBeNull();
    expect(safeUrl('JaVaScRiPt:alert(document.cookie)//.pdf')).toBeNull();
    expect(safeUrl(' \tjavascript:alert(1)')).toBeNull();
    expect(safeUrl('java\nscript:alert(1)')).toBeNull();
    expect(safeUrl('java\tscript:alert(1)')).toBeNull();
    expect(safeUrl('\u0000javascript:alert(1)')).toBeNull();
    expect(safeUrl('vbscript:msgbox(1)')).toBeNull();
    expect(safeUrl('VBScript:msgbox(1)')).toBeNull();
  });

  it('refuses data, file, blob and every other scheme', () => {
    expect(safeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeUrl('data:application/pdf;base64,JVBERi0=')).toBeNull();
    expect(safeUrl('file:///etc/passwd')).toBeNull();
    expect(safeUrl('blob:https://example.com/123')).toBeNull();
    expect(safeUrl('ftp://example.com/x.pdf')).toBeNull();
  });

  it('refuses entity tricks: the address is used as text, never decoded as HTML', () => {
    expect(safeUrl('javascript&colon;alert(1)')).toBeNull();
    expect(safeUrl('&#106;avascript:alert(1)')).toBeNull();
    expect(safeUrl('&#x6A;avascript:alert(1)')).toBeNull();
    expect(safeUrl('javascript&#58;alert(1)//x.pdf')).toBeNull();
  });

  it('refuses an address with no scheme of its own, protocol-relative ones included', () => {
    expect(safeUrl('//evil.example/x.pdf')).toBeNull();
    expect(safeUrl('\\\\evil.example/x.pdf')).toBeNull();
    expect(safeUrl('/uploads/x.pdf')).toBeNull();
    expect(safeUrl('example.com')).toBeNull();
    expect(safeUrl('https:')).toBeNull();
  });

  it('refuses what is not text', () => {
    expect(safeUrl(null)).toBeNull();
    expect(safeUrl(undefined)).toBeNull();
    expect(safeUrl(42)).toBeNull();
    expect(safeUrl({ toString: () => 'https://x.example' })).toBeNull();
    expect(safeUrl('')).toBeNull();
  });

  it('allows a raster image data address only where an image is asked for', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(safeUrl(png)).toBeNull();
    expect(safeUrl(png, { image: true })).toBe(png);
    expect(safeUrl('data:image/svg+xml;base64,PHN2Zz4=', { image: true })).toBeNull();
    expect(safeUrl('data:text/html;base64,PHNjcmlwdD4=', { image: true })).toBeNull();
    expect(safeUrl('javascript:alert(1)', { image: true })).toBeNull();
  });
});
