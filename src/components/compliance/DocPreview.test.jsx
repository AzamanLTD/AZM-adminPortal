import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocFrame, DocPreview } from './DocPreview';

describe('a document a business sent', () => {
  it('never links, frames or draws an address that is not a web address', () => {
    for (const url of ['javascript:alert(1)//x.pdf', 'JAVASCRIPT:alert(1)//x.pdf', 'data:text/html,<script>alert(1)</script>.pdf', ' vbscript:x//.pdf', '//evil.example/x.pdf']) {
      const html = renderToStaticMarkup(<DocPreview url={url} label="Certificate" />);
      expect(html, url).not.toMatch(/javascript|vbscript|data:|evil\.example/i);
      expect(html).not.toMatch(/<(a|iframe|img)\b/);
      expect(html).toContain('not a web address');
    }
  });

  it('draws a web address, as parsed', () => {
    const html = renderToStaticMarkup(<DocPreview url="https://res.cloudinary.com/azaman/id.jpg" label="ID" />);
    expect(html).toContain('src="https://res.cloudinary.com/azaman/id.jpg"');
  });

  it('frames a PDF in a sandbox that grants nothing: no scripts, no same origin', () => {
    const html = renderToStaticMarkup(<DocFrame href="https://res.cloudinary.com/azaman/cert.pdf" label="Certificate" pdf />);
    expect(html).toMatch(/<iframe[^>]*\ssandbox=""/);
    expect(html).not.toMatch(/allow-scripts|allow-same-origin/);
  });
});
