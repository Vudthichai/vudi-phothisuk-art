// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { MemoryRouter, Link } from 'react-router-dom';
const policy = vi.hoisted(() => ({ eligible: true, signal: false }));
vi.mock('./analytics/config', async importOriginal => ({
  ...await importOriginal<typeof import('./analytics/config')>(),
  productionEligible: () => policy.eligible, privacySignal: () => policy.signal,
}));
async function setup(path = '/collections/oceans/mermaid-tail/') {
  const { Analytics } = await import('./analytics/Analytics');
  return render(<StrictMode><MemoryRouter initialEntries={[path]}><Analytics/>
    <Link to="/collections/oceans/">Collection</Link><Link to="/collections/oceans/mermaid-tail/">Artwork</Link>
    <Link to="/exhibitions/">Exhibition</Link><Link to="/exhibitions/?email=private@example.com#secret">Query only</Link>
    <a href="mailto:test@example.com?body=private" data-analytics-artwork="/collections/oceans/mermaid-tail">Inquire</a>
  </MemoryRouter></StrictMode>);
}
const commands = () => (window.dataLayer ?? []).map(args => Array.from(args));
const events = (name: string) => commands().filter(args => args[0] === 'event' && args[1] === name);
beforeEach(() => {
  vi.resetModules(); policy.eligible = true; policy.signal = false;
  window.history.replaceState({}, '', '/');
  localStorage.clear(); document.head.innerHTML = ''; window.dataLayer = undefined; window.gtag = undefined;
  window.addEventListener('click', preventNavigation);
});
const preventNavigation = (event: Event) => event.preventDefault();
afterEach(() => { cleanup(); window.removeEventListener('click', preventNavigation); vi.restoreAllMocks(); });

it('makes no Google requests/commands until acceptance; StrictMode emits one initial view', async () => {
  await setup('/collections/oceans/mermaid-tail/?email=private@example.com#secret');
  expect(document.getElementById('vpa-google-tag')).toBeNull(); expect(window.dataLayer).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  await waitFor(() => expect(events('page_view')).toHaveLength(1));
  expect(events('artwork_view')).toHaveLength(1);
  expect(document.querySelectorAll('#vpa-google-tag')).toHaveLength(1);
  const config = commands().find(args => args[0] === 'config')!;
  expect(config[1]).toBe('G-0S3J4CK8RP'); expect(config[2]).toMatchObject({ send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
  expect(JSON.stringify(commands())).not.toMatch(/private|secret|\?email/);
});
it('tracks one view per real route transition, including returns, while ignoring query/hash changes', async () => {
  await setup(); fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  fireEvent.click(screen.getByText('Collection')); fireEvent.click(screen.getByText('Artwork'));
  fireEvent.click(screen.getByText('Exhibition')); fireEvent.click(screen.getByText('Query only'));
  expect(events('page_view')).toHaveLength(4); expect(events('collection_view')).toHaveLength(1);
  expect(events('artwork_view')).toHaveLength(2); expect(events('exhibition_interest')).toHaveLength(1);
  expect(JSON.stringify(commands())).not.toMatch(/private|secret/);
});
it('inquiry clicks contain catalog IDs only and are never leads or sales; withdrawal stops tracking', async () => {
  await setup(); fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  fireEvent.load(document.getElementById('vpa-google-tag')!);
  const link = screen.getByText('Inquire');
  // Do not follow a mailto in the test; the document listener observes the click.
  fireEvent.click(link);
  expect(events('artwork_inquiry_click')).toHaveLength(1);
  expect(JSON.stringify(events('artwork_inquiry_click'))).not.toMatch(/mailto|test@example|body|private/);
  expect(events('purchase')).toHaveLength(0); expect(events('generate_lead')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Analytics preferences' }));
  fireEvent.click(screen.getByRole('button', { name: 'Decline analytics' }));
  const count = events('page_view').length; fireEvent.click(screen.getByText('Collection')); fireEvent.click(link);
  expect(events('page_view')).toHaveLength(count); expect(events('artwork_inquiry_click')).toHaveLength(1);
  expect(window['ga-disable-G-0S3J4CK8RP']).toBe(true);
});
it('never loads tracking on local/preview builds even with saved consent', async () => {
  policy.eligible = false;
  localStorage.setItem('vpa.analytics-consent.v1', JSON.stringify({ choice: 'granted', time: Date.now() }));
  await setup(); expect(screen.queryByText('Accept analytics')).toBeNull(); expect(window.dataLayer).toBeUndefined();
  expect(document.getElementById('vpa-google-tag')).toBeNull();
});
it('respects browser privacy signals and does not expose an accept action', async () => {
  policy.signal = true; await setup();
  expect(screen.queryByText('Accept analytics')).toBeNull(); expect(window.dataLayer).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Analytics preferences' }));
  expect(screen.getByText(/privacy signal is respected/)).toBeTruthy();
});
it('ignores unknown paths and expired consent', async () => {
  localStorage.setItem('vpa.analytics-consent.v1', JSON.stringify({ choice: 'granted', time: 1 }));
  await setup('/private@example.com'); fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  expect(events('page_view')).toHaveLength(0); expect(document.getElementById('vpa-google-tag')).toBeNull();
  expect(window.dataLayer).toBeUndefined();
});

it('restores accepted consent once and handles unavailable storage without blocking the site', async () => {
  localStorage.setItem('vpa.analytics-consent.v1', JSON.stringify({ choice: 'granted', time: Date.now() }));
  await setup();
  await waitFor(() => expect(events('page_view')).toHaveLength(1));
  expect(screen.queryByText('Accept analytics')).toBeNull();
});
it('keeps a session choice when consent storage is unavailable', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage blocked'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage blocked'); });
  await setup();
  expect(document.getElementById('vpa-google-tag')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  await waitFor(() => expect(events('page_view')).toHaveLength(1));
  fireEvent.click(screen.getByRole('button', { name: 'Analytics preferences' }));
  fireEvent.click(screen.getByRole('button', { name: 'Decline analytics' }));
  expect(window['ga-disable-G-0S3J4CK8RP']).toBe(true);
});
it('attributes an approved gallery landing after consent, preserves it through SPA navigation, and deduplicates views', async () => {
  const search = '?utm_source=gallery-outreach&utm_medium=email&utm_campaign=forest-flowers-2026&utm_content=gallery-001&email=private@example.com&gclid=secret';
  window.history.replaceState({}, '', '/' + search);
  await setup();
  expect(window.dataLayer).toBeUndefined(); expect(document.getElementById('vpa-google-tag')).toBeNull();
  fireEvent.click(screen.getByText('Collection')); // browse before consent: no event queue
  expect(window.dataLayer).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  await waitFor(() => expect(events('page_view')).toHaveLength(1));
  const config = commands().find(c => c[0] === 'config')!;
  expect(config[2]).toMatchObject({ campaign_source: 'gallery-outreach', campaign_medium: 'email', campaign_name: 'forest-flowers-2026', campaign_content: 'gallery-001', send_page_view: false });
  fireEvent.click(screen.getByText('Artwork')); fireEvent.click(screen.getByText('Collection'));
  expect(events('page_view')).toHaveLength(3);
  expect(commands().filter(c => c[0] === 'config')).toHaveLength(1);
  expect(JSON.stringify(commands())).not.toMatch(/private@example|secret|gclid|\?utm_/);
});
it('does not configure attribution for personal or unapproved UTM values', async () => {
  window.history.replaceState({}, '', '/?utm_source=jane-smith&utm_medium=email&utm_campaign=forest-flowers-2026');
  await setup(); fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  await waitFor(() => expect(events('page_view')).toHaveLength(1));
  expect(JSON.stringify(commands())).not.toMatch(/jane-smith/);
  expect(commands().find(c => c[0] === 'config')![2]).toMatchObject({ campaign_source: '', campaign_medium: '', campaign_name: '', campaign_content: '', campaign_id: '', campaign_term: '' });
});

it('instruments commerce and certificate actions only with analytics consent', async () => {
  await setup('/studio-editions/mother-nature/');
  const { trackPrint, trackCertificate } = await import('./analytics/tracker');
  fireEvent.click(screen.getByRole('button', { name: 'Decline analytics' }));
  trackPrint('select_print_size', 'mother-nature', 'Mother Nature', '12x16', 9500);
  expect(events('view_item')).toHaveLength(0);
  expect(events('select_print_size')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Analytics preferences' }));
  fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  expect(events('view_item')).toHaveLength(1);
  trackPrint('select_print_size', 'mother-nature', 'Mother Nature', '12x16', 9500);
  trackPrint('begin_checkout', 'mother-nature', 'Mother Nature', '12x16', 9500,
    { shippingCents: 1285, taxCents: 755 });
  expect(events('select_print_size')).toHaveLength(1);
  expect(events('begin_checkout')[0][2]).toMatchObject({
    value: 95, shipping: 12.85, tax: 7.55, currency: 'USD',
    items: [{ item_id: 'mother-nature', item_variant: '12x16', quantity: 1, price: 95 }],
  });
  trackCertificate('ar_target_found', 'mother-nature');
  trackCertificate('ar_target_found', 'private@example.com');
  expect(events('ar_target_found')).toHaveLength(1);
});

it('withdraws the order consent token without sending browser identifiers', async () => {
  await setup('/studio-editions/mother-nature/');
  const tracker = await import('./analytics/tracker');
  expect(await tracker.checkoutAnalytics()).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Accept analytics' }));
  fireEvent.load(document.getElementById('vpa-google-tag')!);
  window.gtag = (...args) => {
    if (args[0] === 'get') (args[3] as (value: unknown) => void)(args[2] === 'client_id' ? '123.456' : '42');
  };
  const fetcher = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', fetcher);
  try {
    const context = await tracker.checkoutAnalytics();
    expect(context).toMatchObject({ clientId: '123.456', sessionId: 42 });
    fireEvent.click(screen.getByRole('button', { name: 'Analytics preferences' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decline analytics' }));
    expect(await tracker.checkoutAnalytics()).toBeUndefined();
    expect(fetcher.mock.calls[0][0]).toBe('/api/studio-print/analytics-withdraw');
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ token: context?.token });
  } finally {
    vi.unstubAllGlobals();
  }
});
