// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ArtworkPage, CollectionPage, Home } from './pages/Pages';
import { Gallery } from './components/Gallery';
import { findCollection } from './data';
import { roomPlacement, roomDirections } from './components/RoomStudy';
afterEach(cleanup);
describe('portfolio foundation', () => {
  it('renders a directly opened collection and updates metadata', async () => {
    document.head.innerHTML = '<meta name="description" content="">';
    render(<MemoryRouter initialEntries={['/collections/forest-and-flowers']}><Routes><Route path="collections/:slug" element={<CollectionPage/>}/></Routes></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Forest & Flowers');
    expect(screen.getByText(/No artwork is shown/)).toBeTruthy();
    await waitFor(() => expect(document.title).toBe('Forest & Flowers | Vudi Phothisuk Art'));
  });
  it('handles an unknown collection without inventing content', () => {
    render(<MemoryRouter initialEntries={['/collections/unknown']}><Routes><Route path="collections/:slug" element={<CollectionPage/>}/></Routes></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Page not found.');
  });
  it('exposes accessible mobile navigation and a working featured link', async () => {
    window.scrollTo = () => {};
    const user = userEvent.setup();
    render(<MemoryRouter><Routes><Route element={<Layout/>}><Route index element={<Home/>}/><Route path="collections/:slug" element={<CollectionPage/>}/></Route></Routes></MemoryRouter>);
    const menu = screen.getByRole('button', { name: /Menu/ });
    await user.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Collections' }));
    await user.click(screen.getByRole('link', { name: /The Regal Collection/ }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Regal');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement?.id).toBe('main');
  });
  it('preserves supplied artwork text and reserves image space', () => {
    render(<Gallery artworks={[{ id: 'fixture', title: 'Test fixture only', image: { src: '/fixture.webp', alt: 'Test image', width: 800, height: 1000 } }]}/>);
    const image = screen.getByRole('img');
    expect(image.getAttribute('loading')).toBe('lazy');
    expect(image.getAttribute('width')).toBe('800');
    expect(screen.getByText('Test fixture only')).toBeTruthy();
  });
});

describe('The Oceans portfolio', () => {
  function openOceans(path = '/collections/oceans') {
    return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="collections/:slug" element={<CollectionPage/>}/><Route path="collections/:slug/:artworkSlug" element={<ArtworkPage/>}/></Routes></MemoryRouter>);
  }
  it('opens a painting from the gallery and shows its approved narrative', async () => {
    const user = userEvent.setup();
    openOceans();
    expect(screen.getAllByRole('img')).toHaveLength(11);
    await user.click(screen.getByRole('link', { name: 'View Manta' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Manta');
    expect(screen.getByText(/A spotted ray glides/)).toBeTruthy();
    expect(screen.getByText('Sold')).toBeTruthy();
    expect(screen.queryByText('Inquire about this artwork →')).toBeNull();
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(screen.queryByRole('heading', { name: 'Details' })).toBeNull();
  });
  it('loads a direct artwork URL and distinguishes illustrative room views', () => {
    openOceans('/collections/oceans/golden-sand-beach');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Golden Sand Beach');
    expect(screen.getByText(/Room study · illustrative scale/)).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Golden Sand Beach, at home.' })).toBeTruthy();
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(screen.getByText('Sold')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Inquire about/ })).toBeNull();
    expect(screen.queryByText('Available')).toBeNull();
    expect(screen.getAllByRole('img')[0].getAttribute('fetchpriority')).toBe('high');
  });
  it('does not confuse an artwork with the identically named collection', () => {
    openOceans('/collections/oceans/the-oceans');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('The Oceans');
    expect(screen.getByText(/A wide shoreline unfolds/)).toBeTruthy();
  });
  it('keeps previous and next navigation in exhibition order and marks Dark Scales sold', async () => {
    const user = userEvent.setup();
    openOceans('/collections/oceans/dark-scales');
    expect(screen.getByText('Sold')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Inquire about/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Previous painting: Manta/ }).getAttribute('href')).toBe('/collections/oceans/manta/');
    await user.click(screen.getByRole('link', { name: /Next painting.*Mermaid Tail/ }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Mermaid Tail');
  });
  it('has no previous link on the first painting and no next link on the last', () => {
    const first = openOceans('/collections/oceans/the-oceans');
    expect(screen.queryByRole('link', { name: /Previous painting/ })).toBeNull();
    first.unmount();
    openOceans('/collections/oceans/arctic-ocean');
    expect(screen.queryByRole('link', { name: /Next painting/ })).toBeNull();
  });
  it('uses the selected Beach Day photo in both its hero and room study without repainting it', () => {
    const { container } = openOceans('/collections/oceans/beach-day');
    const hero = container.querySelector('.artwork-primary')!;
    const staged = container.querySelector('.curated-room-art')!;
    expect(hero.getAttribute('src')).toContain('beach-day-artist-selection');
    expect(staged.getAttribute('src')).toBe(hero.getAttribute('src'));
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull();
    expect(screen.getByText('Room study · illustrative scale')).toBeTruthy();
  });
  it('gives every Oceans painting a real room asset using its exact hero and the approved section order', () => {
    const backgrounds = new Set<string>();
    for (const artwork of findCollection('oceans')!.artworks) {
      const view = openOceans(`/collections/oceans/${artwork.slug}`);
      const room = view.container.querySelector('.curated-room-study')!;
      const hero = view.container.querySelector('.artwork-primary')!;
      const staged = room.querySelector('.curated-room-art')!;
      expect(staged.getAttribute('src')).toBe(hero.getAttribute('src'));
      const background = room.querySelector('.curated-room-background')!.getAttribute('src')!;
      backgrounds.add(background);
      expect(room.textContent).not.toMatch(/modeled|12 ft|96-inch|84-inch/);
      expect(room.querySelector('[role="img"]')!.getAttribute('aria-label')).not.toMatch(/modeled|12 ft|sofa/);
      expect(hero.compareDocumentPosition(room) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const detail = view.container.querySelector('.craftsmanship-study');
      expect(detail).toBeNull();
      const navigation = view.container.querySelector('.artwork-pagination')!;
      expect((detail ?? room).compareDocumentPosition(navigation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      view.unmount();
    }
    expect(backgrounds.size).toBe(11);
  });
  it('scales the 72-inch-wide painting three times wider than a 24-inch portrait on the same model wall', () => {
    const artworks = findCollection('oceans')!.artworks;
    const panorama = roomPlacement(artworks.find(item => item.slug === 'the-oceans')!)!;
    const portrait = roomPlacement(artworks.find(item => item.slug === 'summer-swells')!)!;
    expect(panorama.widthInches).toBe(72);
    expect(portrait.widthInches).toBe(24);
    expect(panorama.widthPercent / portrait.widthPercent).toBeCloseTo(3);
    expect(roomPlacement({ ...artworks[0], dimensions: undefined })).toBeNull();
  });
  it('calibrates the six-foot Oceans canvas to three quarters of its modeled eight-foot sofa', () => {
    const artwork = findCollection('oceans')!.artworks.find(item => item.slug === 'the-oceans')!;
    const placement = roomPlacement(artwork, roomDirections['the-oceans'])!;
    expect(placement.widthPercent / 88).toBeCloseTo(72 / 96);
    expect(placement.leftPercent + placement.widthPercent / 2).toBe(50);
  });
  it('keeps Sunset Waves at 24 by 36 inches above its illustrative console', () => {
    const artwork = findCollection('oceans')!.artworks.find(item => item.slug === 'sunset-waves')!;
    const placement = roomPlacement(artwork, roomDirections['sunset-waves'])!;
    expect(placement.widthInches).toBe(24);
    expect(placement.widthPercent / 67).toBeCloseTo(24 / 84);
    expect(placement.widthPercent).toBeCloseTo(24 / 84 * 67);
  });
  it('shows not-found for a painting outside its collection', () => {
    openOceans('/collections/regal-collection/manta');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Page not found.');
  });
  it('presents the artist-selected Mermaid Tail photograph without weak supplementary shots', () => {
    const { container } = openOceans('/collections/oceans/mermaid-tail');
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(container.querySelector('.artwork-primary')?.getAttribute('src')).toContain('artist-selection');
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull();
  });
});

describe('homepage artwork encounter', () => {
  it('opens on the selected detail and lets visitors inspect the complete painting', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Home/></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1, name: 'Make some art today.' })).toBeTruthy();
    fireEvent.load(document.querySelector('.mother-nature-full')!);
    const control = screen.getByRole('button', { name: /View full painting/ });
    expect(control.getAttribute('aria-pressed')).toBe('false');
    await user.click(control);
    expect(screen.getByAltText(/Mother Nature, complete painting/)).toBeTruthy();
    expect(control.getAttribute('aria-pressed')).toBe('true');
    await user.click(control);
    expect(screen.getByAltText(/Detail of Mother Nature/)).toBeTruthy();
    const painting = screen.getByRole('button', { name: 'View Mother Nature, complete painting' });
    painting.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByAltText(/Mother Nature, complete painting/)).toBeTruthy();
    await user.click(control);
    await user.click(painting);
    expect(screen.getByAltText(/Mother Nature, complete painting/)).toBeTruthy();
    await user.click(control);
    painting.focus();
    await user.keyboard(' ');
    expect(screen.getByAltText(/Mother Nature, complete painting/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Explore Forest & Flowers' }).getAttribute('href')).toBe('/collections/forest-and-flowers/');
  });
});
