// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StudioProduct } from './studio/StudioStore';
import { StudioEditions } from './studio/StudioEditions';
import { studioGallery, studioPrimaryImage } from './studio/gallery';
import { studioEditions } from './studio/editions';
afterEach(cleanup);
it('synchronizes the size selector and each product room image while retaining authentic detail and selection',()=>{
 for(const edition of studioEditions){
  const path=`/studio-editions/exact-gallery/${edition.artworkId}-1122.webp`;
  expect(studioPrimaryImage(edition).variants.at(-1)?.src).toBe(path);
  expect(studioGallery(edition,'9x12')[0].image).not.toEqual(studioGallery(edition,'12x16')[0].image);
  const view=render(<MemoryRouter initialEntries={[`/studio-editions/${edition.artworkId}/`]}><Routes><Route path="/studio-editions/:productSlug" element={<StudioProduct/>}/></Routes></MemoryRouter>);
  const details=within(view.container.querySelector<HTMLFieldSetElement>('.studio-size-options-details')!);
  const smallPath=`/studio-editions/size-gallery/${edition.artworkId}-9x12-1122.webp`;
  const assertSelection=(sizeId: string)=>{
   for(const radio of details.getAllByRole('radio')){
    expect((radio as HTMLInputElement).checked).toBe((radio as HTMLInputElement).value===sizeId);
   }
  };
  assertSelection('9x12');
  expect(view.container.querySelector('.studio-product-image img')?.getAttribute('src')).toBe(smallPath);
  expect(view.container.querySelector('.studio-gallery-views button img')?.getAttribute('src')).toBe(smallPath);
  fireEvent.click(details.getByRole('radio',{name:'12 × 16 inches — $95'}));
  assertSelection('12x16');
  expect(view.container.querySelector('.studio-product-image img')?.getAttribute('src')).toBe(path);
  expect(view.container.querySelector('.studio-gallery-views button img')?.getAttribute('src')).toBe(path);
  expect(studioGallery(edition,'12x16')[0].image).toBe(studioPrimaryImage(edition));
  expect(view.container.querySelector('.studio-gallery-caption')?.textContent).toBe('In a Space');
  expect([...view.container.querySelectorAll('img')].some(i=>i.getAttribute('src')?.includes('/mockups/'))).toBe(false);
  expect(view.container.querySelector('.studio-product-price')?.textContent).toContain('$95');
  fireEvent.click(screen.getByRole('button',{name:'Clean Print View'}));
  const detailPath=view.container.querySelector('.studio-product-image img')?.getAttribute('src');
  expect(detailPath).toContain(`/studio-editions/${edition.artworkId}-print-`);
  assertSelection('12x16');
  fireEvent.click(details.getByRole('radio',{name:'9 × 12 inches — $45'}));
  assertSelection('9x12');
  expect(view.container.querySelector('.studio-gallery-caption')?.textContent).toBe('Clean Print View');
  expect(view.container.querySelector('.studio-product-image img')?.getAttribute('src')).toBe(detailPath);
  expect(view.container.querySelector('.studio-gallery-views button img')?.getAttribute('src')).toBe(smallPath);
  expect(view.container.querySelector('.studio-product-price strong')?.textContent).toBe('$45');
  fireEvent.click(details.getByRole('radio',{name:'12 × 16 inches — $95'}));
  assertSelection('12x16');
  expect(view.container.querySelector('.studio-gallery-caption')?.textContent).toBe('Clean Print View');
  expect(view.container.querySelector('.studio-product-image img')?.getAttribute('src')).toBe(detailPath);
  expect(view.container.querySelector('.studio-gallery-views button img')?.getAttribute('src')).toBe(path);
  fireEvent.click(screen.getByRole('button',{name:'In a Space'}));
  expect(view.container.querySelector('.studio-product-image img')?.getAttribute('src')).toBe(path);
  expect(view.container.querySelector('.studio-gallery-caption')?.textContent).toBe('In a Space');
  expect(view.container.querySelector('.studio-product-price strong')?.textContent).toBe('$95');
  assertSelection('12x16');
  fireEvent.click(details.getByRole('radio',{name:'9 × 12 inches — $45'}));
  assertSelection('9x12');
  expect(view.container.querySelector('.studio-product-image img')?.getAttribute('src')).toBe(smallPath);
  expect(view.container.querySelector('.studio-gallery-views button img')?.getAttribute('src')).toBe(smallPath);
  expect(view.container.querySelector('.studio-gallery-caption')?.textContent).toBe('In a Space');
  expect(view.container.querySelector('.studio-product-price strong')?.textContent).toBe('$45');
  view.unmount();
 }
});
it('uses clean prints and reviewed 12 × 16 room previews on all five cards',()=>{
 const {container}=render(<MemoryRouter><StudioEditions/></MemoryRouter>);
 const cards=[...container.querySelectorAll('article')];expect(cards).toHaveLength(5);
 cards.forEach((card,index)=>{
  const { artworkId } = studioEditions[index];
  expect(card.querySelector('.studio-edition-image>img')?.getAttribute('src')).toBe(`/studio-editions/${artworkId}-print-1920.webp`);
  expect(card.querySelector('.studio-card-lifestyle source')?.getAttribute('srcset')).toContain(`/studio-editions/exact-gallery/${artworkId}-1122.webp`);
 });
});
