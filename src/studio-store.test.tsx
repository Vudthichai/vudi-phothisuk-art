// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StudioProduct, StudioListing } from './studio/StudioStore';
import { regalStudioEditions, studioArtwork, studioEditions, studioSizes } from './studio/editions';
import { metadata } from './seo/catalog';
import { AvailableArt } from './pages/AvailableArt';
afterEach(cleanup);
it('serves all five distinct product pages with confirmed size pricing and no checkout', () => {
  for (const edition of studioEditions) {
    const view=render(<MemoryRouter initialEntries={[`/studio-editions/${edition.artworkId}/`]}><Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes></MemoryRouter>);
    const details=within(view.container.querySelector<HTMLFieldSetElement>('.studio-size-options-details')!);
    expect(document.querySelector('.studio-product-price')?.textContent).toContain('$45');
    expect(details.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(document.querySelector('.studio-framing-note')?.textContent).toBe('Room view and framing are illustrative.');
    expect(studioSizes.map(s=>s.priceCents)).toEqual([4500,9500]);
    const larger=details.getByRole('radio',{name:'12 × 16 inches — $95'});
    fireEvent.click(larger);expect((larger as HTMLInputElement).checked).toBe(true);
    expect(document.querySelector('.studio-product-price strong')?.textContent).toBe('$95');
    fireEvent.click(details.getByRole('radio',{name:'9 × 12 inches — $45'}));
    expect(document.querySelector('.studio-product-price strong')?.textContent).toBe('$45');
    expect(screen.getByRole('link',{name:'View the original painting'}).getAttribute('href')).toBe(`/collections/forest-and-flowers/${edition.artworkId}/`);
    expect(document.querySelector('input[type="email"],input[name="card"],a[href*="checkout"]')).toBeNull();
    expect(screen.queryByRole('button',{name:/buy|cart|checkout/i})).toBeNull();
    const meta=metadata(`/studio-editions/${edition.artworkId}/`);
    expect(meta.title).toContain('Studio Print');expect(meta.description).toContain('Studio Print');
    expect(screen.getByText('Studio Print · Forest & Flowers')).toBeTruthy();
    studioArtwork(edition).description.forEach(p=>expect([...document.querySelectorAll('.studio-product-story p')].some(node=>node.textContent===p)).toBe(true));
    const reproduction = screen.getByText(/fine-art photographic reproduction/);
    expect(reproduction.previousElementSibling?.className).toBe('studio-product-price');
    expect(reproduction.textContent).not.toMatch(/acrylic|plaster|canvas/i);
    if (edition.artworkId === '75-leaves') {
      expect(reproduction.textContent).toBe("A fine-art photographic reproduction of Vudi Phothisuk's original sculptural mixed-media painting, honoring WWII pilot Wallace N. 'Wally' King and his 75 combat missions.");
    }
    expect(screen.getByRole('button', { name: 'Clean Print View' })).toBeTruthy();
    expect(view.container.querySelector('.studio-original-link')?.previousElementSibling?.className).toBe('studio-product-designation');
    expect(document.querySelector('.studio-returns-policy[open]')).toBeNull();
    expect(meta.indexable).toBe(true);expect(meta.graph[0]['@type']).toBe('ProductGroup');expect(meta.graph[0]).not.toHaveProperty('offers');expect(meta.social).toBeTruthy();
    view.unmount();
  }
});
it('links listing cards to standalone products and rejects unknown products',()=>{
 const view=render(<MemoryRouter><StudioListing/></MemoryRouter>);
 expect(screen.getAllByRole('article')).toHaveLength(8);
 screen.getAllByRole('article').forEach(card=>expect(card.querySelector('a')?.getAttribute('href')).toMatch(/^\/studio-editions\/[^/]+\/$/));view.unmount();
 render(<MemoryRouter initialEntries={['/studio-editions/missing/']}><Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes></MemoryRouter>);
 expect(screen.getByRole('heading',{name:'Page not found.'})).toBeTruthy();
});
it('places Studio Editions and inquiry-only Forest originals before earlier collections without changing inventory',()=>{
 const {container}=render(<MemoryRouter><AvailableArt/></MemoryRouter>);
 const groups=[...container.querySelector('.available-art')!.children].filter(n=>n.tagName==='SECTION');
 expect(groups.map(n=>n.querySelector('h2')?.textContent)).toEqual(['Forest & Flowers — Studio Editions','The Regal Collection — Studio Prints','Forest & Flowers — Original Artworks','Earlier Collections']);
 expect(container.querySelectorAll('.available-painting')).toHaveLength(6);
 expect(container.querySelectorAll('.available-forest-painting')).toHaveLength(8);
 expect(container.querySelector('.available-forest-originals')?.textContent).toContain('availability by inquiry');
});

it.each([
  { mode: 'live', checkout: true, maxQuantity: 1 },
  { mode: 'live', checkout: false, maxQuantity: 1 },
  { mode: 'off', checkout: false },
])('leaves ordering to the existing checkout gate ($mode, $checkout)', async status => {
  const fetcher = vi.fn(async (_path: string, _options: RequestInit) => Response.json(status));
  vi.stubGlobal('fetch', fetcher);
  try {
    render(<MemoryRouter initialEntries={['/studio-editions/mother-nature/']}>
      <Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes>
    </MemoryRouter>);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    if (status.checkout) {
      await screen.findByRole('button', { name: 'Review shipping and total' });
    } else {
      expect(screen.queryByRole('button', { name: 'Review shipping and total' })).toBeNull();
      expect(screen.queryByText(/Available to order/)).toBeNull();
    }
    expect(fetcher.mock.calls[0]).toEqual(['/api/studio-print/status', expect.objectContaining({ signal: expect.any(AbortSignal) })]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('reviews a promotional code and shows the full discounted breakdown', async () => {
  const fetcher = vi.fn(async (_path: string, _options: RequestInit) => Response.json({
    reviewId: '12345678-1234-1234-1234-123456789012',
    originalPrintCents: 4500, discountCents: 1800, printCents: 2700, promotionCode: 'FOREST40',
    shippingCents: 1285, taxCents: 279, totalCents: 4264, expires: Date.now() + 60_000,
  }));
  vi.stubGlobal('fetch', fetcher);
  try {
    const { StudioCheckout } = await import('./studio/StudioCheckout');
    const view = render(<StudioCheckout artwork="mother-nature" title="Mother Nature" size={studioSizes[0]}/>);
    fireEvent.change(screen.getByLabelText('Promotional code'), { target: { value: 'forest40' } });
    fireEvent.submit(view.container.querySelector('form')!);
    await screen.findByRole('button', { name: 'Continue to Square' });
    const summary = view.container.querySelector('.studio-quote')!;
    expect([...summary.querySelectorAll('dd')].map(node => node.textContent))
      .toEqual(['$45.00', '−$18.00', '$27.00', '$12.85', '$2.79', '$42.64']);
    const [path, request] = fetcher.mock.calls[0];
    expect(path).toBe('/api/studio-print/review');
    expect(JSON.parse(String(request.body)).promotionCode).toBe('forest40');
    fireEvent.change(screen.getByLabelText('Promotional code'), { target: { value: '' } });
    expect(screen.queryByRole('button', { name: 'Continue to Square' })).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('caps Add to cart at ten prints across artworks and sizes with a bulk inquiry link', async () => {
  const key = 'studio-print-cart-v1';
  localStorage.setItem(key, JSON.stringify([
    { artwork: 'ethereal-bloom', size: '9x12', quantity: 5 },
    { artwork: 'mother-nature', size: '12x16', quantity: 4 },
  ]));
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ mode: 'live', checkout: true, cart: true })));
  try {
    render(<MemoryRouter initialEntries={['/studio-editions/mother-nature/']}>
      <Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes>
    </MemoryRouter>);
    const add = await screen.findByRole<HTMLButtonElement>('button', { name: 'Add to cart' });
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    expect(add.disabled).toBe(true);
    expect(screen.getByRole('link', { name: 'View cart (10)' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Inquire about a larger order' }).getAttribute('href')).toBe('#studio-volume-orders');
    fireEvent.click(add);
    const lines = JSON.parse(localStorage.getItem(key)!);
    expect(lines.map((line: { quantity: number }) => line.quantity)).toEqual([5, 4, 1]);
  } finally {
    localStorage.removeItem(key);
    vi.unstubAllGlobals();
  }
});

it('shows Regal prices and references without exposing checkout when the Regal gate is off', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({mode: 'live', checkout: true, cart: true}));
  try {
    for (const edition of regalStudioEditions) {
      const view = render(<MemoryRouter initialEntries={[`/studio-editions/${edition.artworkId}/`]}><Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes></MemoryRouter>);
      expect(screen.queryByText('Online ordering is currently unavailable.')).toBeNull();
      expect((await screen.findByRole('status')).textContent).toBe('Online ordering is currently unavailable.');
      expect(screen.getByText('Clean Print View')).toBeTruthy();
      expect(screen.getByRole('link', { name: 'View the original painting' }).getAttribute('href')).toBe(`/collections/regal-collection/${edition.artworkId}/`);
      expect(view.container.querySelector('.studio-primary-action, .studio-checkout')).toBeNull();
      fireEvent.click(screen.getByRole('radio', { name: '12 × 16 inches — $95' }));
      expect(view.container.querySelector('.studio-product-price')?.textContent).toBe('$95');
      view.unmount();
    }
    expect(fetch).toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
