// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Home } from './pages/Pages';
import { AvailableArt } from './pages/AvailableArt';
import { Layout } from './components/Layout';
import { HomeExhibition } from './home/HomeEditorial';
import photographs from './home/exhibition-photographs.json';
afterEach(cleanup);
it('keeps the artist portfolio and a compact playlist link',()=>{
 const {container}=render(<MemoryRouter><Home/></MemoryRouter>);
 expect(screen.getByRole('heading',{level:1,name:'Make some art today.'})).toBeTruthy();expect(container.querySelector('.mother-nature')).toBeTruthy();expect(screen.getByText(/A hidden goddess emerges/)).toBeTruthy();
 expect(screen.queryByText('Bring a little nature home.')).toBeNull();
 expect(container.querySelector('a[href^="/studio-editions"]')).toBeNull();
 expect(container.querySelector('img[src^="/studio-editions/"]')).toBeNull();
 expect(screen.getByRole('link',{name:/Explore Forest & Flowers/})).toBeTruthy();
 expect(screen.queryByText('Behind the work')).toBeNull();
 expect(screen.queryByRole('link',{name:'Meet the artist'})).toBeNull();
 expect(screen.queryByRole('link',{name:'Talk with Vudi'})).toBeNull();
 expect(container.querySelector('.home-artist-introduction')).toBeNull();
 const intro = screen.getByRole('region', { name: 'A presence within the forest.' });
 expect(within(intro).getByRole('link', { name: 'Studio playlist on Spotify' }).getAttribute('href')).toBe('https://open.spotify.com/playlist/1yPKqH9fszS1eUoPiubrAI');
 expect(screen.queryByRole('region', { name: 'In the studio' })).toBeNull();
 expect(screen.queryByRole('region', { name: 'Something uniquely yours.' })).toBeNull();
 expect(container.textContent).not.toContain('FOREST40');
 expect(container.querySelector('img[src="/brand/msat-floral.png"]')).toBeNull();
});
it('removes Selected Collections from the homepage while retaining collection access in navigation and Available Art',()=>{
 const home=render(<MemoryRouter><Home/></MemoryRouter>);expect(screen.queryByRole('region',{name:'Selected Collections'})).toBeNull();expect(home.container.querySelector('.home-selected')).toBeNull();home.unmount();
 const layout=render(<MemoryRouter><Layout/></MemoryRouter>);fireEvent.click(screen.getByRole('button',{name:/Menu/}));fireEvent.click(screen.getByRole('button',{name:'Collections'}));const nav=screen.getByRole('navigation',{name:'Main navigation'});expect(within(nav).getByRole('link',{name:'The Oceans'}).getAttribute('href')).toBe('/collections/oceans/');expect(within(nav).getByRole('link',{name:/The Regal Collection/}).getAttribute('href')).toBe('/collections/regal-collection/');layout.unmount();
 render(<MemoryRouter><AvailableArt/></MemoryRouter>);expect(screen.getByRole('link',{name:'View The Oceans'}).getAttribute('href')).toBe('/collections/oceans/the-oceans/');expect(screen.getByRole('link',{name:'View Sahara'}).getAttribute('href')).toBe('/collections/regal-collection/sahara/');
});
it('puts the existing Studio Edition listing before originals without changing the original sequence',()=>{
 const {container}=render(<MemoryRouter><AvailableArt/></MemoryRouter>);const prints=container.querySelector('.studio-editions')!,originals=container.querySelector('.available-forest-originals')!;expect(prints.compareDocumentPosition(originals)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect([...originals.querySelectorAll('h3')].map(h=>h.textContent)).toEqual(['Mother Nature','A Forest Forgotten','Wild Tiger Lilies','Ethereal Bloom','Gilded Bloom','Moss & Mushrooms','Blooming Desire','Dragon Lily']);
});
it('makes Studio Editions a first-level navigation link that closes the mobile menu on activation',()=>{
 window.scrollTo=()=>{};render(<MemoryRouter><Routes><Route element={<Layout/>}><Route index element={<p>Home</p>}/><Route path="studio-editions" element={<h1>Print destination</h1>}/></Route></Routes></MemoryRouter>);fireEvent.click(screen.getByRole('button',{name:/Menu/}));const nav=screen.getByRole('navigation',{name:'Main navigation'});fireEvent.click(within(nav).getByRole('link',{name:'Studio Editions'}));expect(screen.getByRole('heading',{name:'Print destination'})).toBeTruthy();expect(screen.getByRole('button',{name:/Menu/}).getAttribute('aria-expanded')).toBe('false');
});
it('never shows invented exhibition imagery when source files are unavailable',()=>{
 const {container}=render(<MemoryRouter><HomeExhibition/></MemoryRouter>);if(photographs.length<2)expect(container.querySelector('section')).toBeNull();else expect(container.querySelectorAll('img').length).toBeGreaterThanOrEqual(2);
});
