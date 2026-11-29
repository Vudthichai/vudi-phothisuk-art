// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StudioProduct, StudioListing } from './studio/StudioStore';
import { studioArtwork, studioEditions, studioSizes } from './studio/editions';
import { metadata } from './seo/catalog';
import { AvailableArt } from './pages/AvailableArt';
afterEach(cleanup);
it('serves all five distinct product pages with confirmed size pricing and no checkout', () => {
  for (const edition of studioEditions) {
    const view=render(<MemoryRouter initialEntries={[`/studio-editions/${edition.artworkId}/`]}><Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes></MemoryRouter>);
    const details=within(view.container.querySelector<HTMLFieldSetElement>('.studio-size-options-details')!);
    const gallery=within(view.container.querySelector<HTMLFieldSetElement>('.studio-size-options-gallery')!);
    expect(document.querySelector('.studio-product-price')?.textContent).toContain('$45Selected size · Check availability');
    expect(details.getAllByRole('radio')).toHaveLength(2);
    expect(gallery.getAllByRole('radio')).toHaveLength(2);
    expect(document.querySelector('.studio-framing-note')?.textContent).toBe('Prints are sold unframed. Room view and framing are illustrative.');
    expect(studioSizes.map(s=>s.priceCents)).toEqual([4500,9500]);
    const larger=details.getByRole('radio',{name:'12 × 16 inches — $95'});
    fireEvent.click(larger);expect((larger as HTMLInputElement).checked).toBe(true);
    expect(document.querySelector('.studio-size-note')?.textContent).toBe('12 × 16 inches — $95 · Check availability');
    expect(document.querySelector('.studio-product-price strong')?.textContent).toBe('$95');
    fireEvent.click(details.getByRole('radio',{name:'9 × 12 inches — $45'}));
    expect(document.querySelector('.studio-product-price strong')?.textContent).toBe('$45');
    expect(screen.getByRole('link',{name:'View the original artwork'}).getAttribute('href')).toBe(`/collections/forest-and-flowers/${edition.artworkId}/`);
    expect(document.querySelector('input[type="email"],input[name="card"],a[href*="checkout"]')).toBeNull();
    expect(screen.queryByRole('button',{name:/buy|cart|checkout/i})).toBeNull();
    const meta=metadata(`/studio-editions/${edition.artworkId}/`);
    expect(meta.title).toContain('Studio Print');expect(meta.description).toContain('Studio Print');
    expect(screen.getByText('Studio Print · Forest & Flowers')).toBeTruthy();
    studioArtwork(edition).description.slice(0,2).forEach(p=>expect([...document.querySelectorAll('.studio-product-description p')].some(node=>node.textContent===p)).toBe(true));
    expect(screen.getByText('A fine-art reproduction of the original mixed-media painting.')).toBeTruthy();
    expect(meta.indexable).toBe(true);expect(meta.graph[0]['@type']).toBe('ProductGroup');expect(meta.graph[0]).not.toHaveProperty('offers');expect(meta.social).toBeTruthy();
    view.unmount();
  }
});
it('links listing cards to standalone products and rejects unknown products',()=>{
 const view=render(<MemoryRouter><StudioListing/></MemoryRouter>);
 expect(screen.getAllByRole('article')).toHaveLength(5);
 screen.getAllByRole('article').forEach(card=>expect(card.querySelector('a')?.getAttribute('href')).toMatch(/^\/studio-editions\/[^/]+\/$/));view.unmount();
 render(<MemoryRouter initialEntries={['/studio-editions/missing/']}><Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes></MemoryRouter>);
 expect(screen.getByRole('heading',{name:'Page not found.'})).toBeTruthy();
});
it('places inquiry-only Forest originals and Studio Editions before earlier collections without changing inventory',()=>{
 const {container}=render(<MemoryRouter><AvailableArt/></MemoryRouter>);
 const groups=[...container.querySelector('.available-art')!.children].filter(n=>n.tagName==='SECTION');
 expect(groups.map(n=>n.querySelector('h2')?.textContent)).toEqual(['Forest & Flowers — Original Artworks','Forest & Flowers — Studio Editions','Earlier Collections']);
 expect(container.querySelectorAll('.available-painting')).toHaveLength(6);
 expect(container.querySelectorAll('.available-forest-painting')).toHaveLength(8);
 expect(container.querySelector('.available-forest-originals')?.textContent).toContain('availability by inquiry');
});

it('shows the existing Square checkout form only for a verified live size', async () => {
  const fetcher = vi.fn(async (path: string) => Response.json(path.endsWith('/status')
    ? { mode: 'live', checkout: true, maxQuantity: 1 }
    : { products: { 'mother-nature': ['9x12'] } }));
  vi.stubGlobal('fetch', fetcher);
  try {
    const view = render(<MemoryRouter initialEntries={['/studio-editions/mother-nature/']}>
      <Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes>
    </MemoryRouter>);
    await screen.findByRole('button', { name: 'Review shipping and total' });
    const details = within(view.container.querySelector<HTMLFieldSetElement>('.studio-size-options-details')!);
    fireEvent.click(details.getByRole('radio', { name: '12 × 16 inches — $95' }));
    expect(screen.queryByRole('button', { name: 'Review shipping and total' })).toBeNull();
    expect(view.container.querySelector('.studio-size-note')?.textContent).toContain('Check availability');
    expect(fetcher.mock.calls.every(([path]) => path.endsWith('/status') || path.endsWith('/availability'))).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});
