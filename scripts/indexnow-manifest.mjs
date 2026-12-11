import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { isPublicPath } from '../server/indexnow/protocol.mjs';

export function indexNowRevision(html, page, lastmod) {
  if (!page.indexable || !isPublicPath(page.path)) throw new Error(`Nonpublic sitemap route: ${page.path}`);
  const dom = new JSDOM(html);
  try {
    const { document } = dom.window;
    const main = document.querySelector('main');
    if (!main) throw new Error(`Missing public content: ${page.path}`);
    main.querySelectorAll('nav, script, style, [aria-hidden="true"]').forEach(node => node.remove());
    const revision = {
      lastmod,
      title: page.title,
      description: page.description,
      schema: page.jsonLd,
      text: main.textContent.replace(/\s+/g, ' ').trim(),
      images: [...main.querySelectorAll('img[alt]')].filter(img => img.alt).map(img => [img.getAttribute('src'), img.alt]),
    };
    return createHash('sha256').update(JSON.stringify(revision)).digest('hex');
  } finally {
    dom.window.close();
  }
}
