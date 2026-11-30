import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocFrame, DocPreview } from './DocPreview';
import { docFileName } from '@/lib/readers/compliance';

describe('a document a business sent', () => {
  it('never links, frames or draws an address that is not a web address', () => {
    for (const url of ['javascript:alert(1)//x.pdf', 'JAVASCRIPT:alert(1)//x.pdf', 'data:text/html,<script>alert(1)</script>.pdf', ' vbscript:x//.pdf', '//evil.example/x.pdf']) {
      const html = renderToStaticMarkup(<DocPreview url={url} label="Certificate" />);
      expect(html, url).not.toMatch(/javascript|vbscript|data:|evil\.example/i);
      expect(html).not.toMatch(/<(a|iframe|img)\b/);
      expect(html).toContain('not a web address');
    }
  });

  it('draws an image inline, as parsed', () => {
    const html = renderToStaticMarkup(<DocPreview url="https://res.cloudinary.com/azaman/id.jpg" label="ID" />);
    expect(html).toContain('src="https://res.cloudinary.com/azaman/id.jpg"');
    expect(renderToStaticMarkup(<DocFrame href="https://res.cloudinary.com/azaman/id.jpg" label="ID" />)).toMatch(/<img[^>]*src="https:\/\/res\.cloudinary\.com\/azaman\/id\.jpg"/);
  });

  it('never frames a PDF: it is named, typed, and opened in a new tab cut off from the portal', () => {
    const html = renderToStaticMarkup(<DocPreview url="https://res.cloudinary.com/azaman/kyb/cert%20of%20incorporation.pdf?v=2" label="Certificate" />);
    expect(html).not.toMatch(/<iframe\b/);
    expect(html).not.toMatch(/<img\b/);
    expect(html).toContain('cert of incorporation.pdf');
    expect(html).toContain('PDF document');
    expect(html).toContain('Open in a new tab');
    expect(html).toMatch(/<a[^>]*href="https:\/\/res\.cloudinary\.com\/azaman\/kyb\/cert%20of%20incorporation\.pdf\?v=2"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  });

  it('a document\'s name is the last part of its address, as written when it cannot be decoded', () => {
    expect(docFileName('https://files.example/')).toBeNull();
    expect(docFileName('https://files.example/a/b/x.pdf')).toBe('x.pdf');
    expect(docFileName('https://files.example/%E0%A4%A.pdf')).toBe('%E0%A4%A.pdf');
  });
});
