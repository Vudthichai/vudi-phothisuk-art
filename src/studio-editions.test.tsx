// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ArtworkStudioEdition, StudioEditions } from './studio/StudioEditions';
import { studioArtwork, studioCollectionBundle, studioEditions, studioPrintImage } from './studio/editions';
afterEach(cleanup);
it('presents only the five approved reproductions with authentic photographs and no checkout', () => {
  render(<MemoryRouter><StudioEditions/></MemoryRouter>);
  const cards = screen.getAllByRole('article');
  expect(cards.map(card => within(card).getByRole('heading').textContent)).toEqual(['Mother Nature','Ethereal Bloom','Tiger Lily','75 Leaves','A Forest Forgotten']);
  cards.forEach((card, index) => {
    expect(within(card).getByText('Starting at $45')).toBeTruthy();
    expect(within(card).getByText('Made to order')).toBeTruthy();
    expect(card.querySelector('.studio-edition-copy')?.textContent?.startsWith(`${studioArtwork(studioEditions[index]).title}Studio PrintStarting at $45—Made to order`)).toBe(true);
    const artwork = studioArtwork(studioEditions[index]);
    expect(within(card).getByRole('img').getAttribute('src')).toBe(`/studio-editions/exact-gallery/${artwork.id}-1122.webp`);
    expect(studioPrintImage(studioEditions[index]).variants.map(v => v.src)).toEqual([640,1280,1920].map(size => `/studio-editions/${artwork.id}-print-${size}.webp`));
    expect(within(card).getByRole('link',{name:artwork.title}).getAttribute('href')).toBe(`/studio-editions/${artwork.id}/`);
  });
  expect(screen.getByText('$180')).toBeTruthy();
  expect(studioCollectionBundle.editionIds).toEqual(studioEditions.map(edition => edition.id));
  expect(screen.queryByRole('button')).toBeNull();
  expect(document.querySelector('form, input:not([type="radio"]), iframe, a[href^="mailto:"]')).toBeNull();
  expect(document.querySelector('.studio-editions-grid')?.textContent).not.toMatch(/reproduction|unsigned|beneficiary|Paper|production details|View edition details/i);
});
it('limits individual panels to eligible art and preserves gifted originals as Not for Sale', () => {
  for (const edition of studioEditions) {
    const artwork = studioArtwork(edition);
    const view = render(<MemoryRouter><ArtworkStudioEdition artworkId={artwork.id}/></MemoryRouter>);
    expect(screen.getByRole('heading',{name:`${artwork.title} — Studio Print`})).toBeTruthy();
    if (['tiger-lily','75-leaves'].includes(artwork.id)) {
      expect(artwork.availability).toBe('not-for-sale');
    }
    expect(view.container.textContent).toContain('Starting at $45—Made to order');
    expect(screen.getByRole('link',{name:`Shop ${artwork.title} Studio Print`}).getAttribute('href')).toBe(`/studio-editions/${artwork.id}/`);
    view.unmount();
  }
  const { container } = render(<MemoryRouter><ArtworkStudioEdition artworkId="dragon-lily"/></MemoryRouter>);
  expect(container.innerHTML).toBe('');
});
it('uses confirmed giving metadata while keeping unapproved print imagery unavailable', () => {
  render(<MemoryRouter><StudioEditions/></MemoryRouter>);
  expect(document.querySelectorAll('.studio-card-giving')).toHaveLength(2);
  expect(studioEditions.find(e => e.artworkId === '75-leaves')?.contribution).toMatchObject({percentOfProfit:75,beneficiary:null,status:'artist-confirmed'});
  expect(studioEditions.find(e => e.artworkId === 'a-forest-forgotten')?.contribution).toMatchObject({percentOfProfit:20,beneficiary:'Junglekeepers',status:'artist-confirmed'});
  expect(() => studioPrintImage({artworkId:'unapproved'})).toThrow('Missing approved Studio print photograph');
});
