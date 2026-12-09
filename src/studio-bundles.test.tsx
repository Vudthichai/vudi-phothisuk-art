// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StudioEditions } from './studio/StudioEditions';
import { studioCollectionBundle, studioEditions } from './studio/editions';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('presents both size bundles with confirmed retail values, prices and savings, with size-specific photographs and no checkout',()=>{
 const {container}=render(<MemoryRouter><StudioEditions/></MemoryRouter>);
 const options=[...container.querySelectorAll('.studio-bundle-option')];
 expect(options).toHaveLength(2);
 for(const [i,amounts] of [[0,['$225','$180','$45']],[1,['$475','$380','$95']]] as const){
  amounts.forEach(amount=>expect(options[i].textContent).toContain(amount));
  expect(within(options[i] as HTMLElement).getByText('Coming Soon')).toBeTruthy();
 }
 for (const [index, size] of ['9x12', '12x16'].entries()) {
  const image = options[index].querySelector<HTMLImageElement>('.studio-bundle-gallery img');
  expect(image?.getAttribute('src')).toBe(`/studio-editions/bundles/${size}-1280.webp`);
  expect(image?.getAttribute('srcset')).toContain(`/studio-editions/bundles/${size}-640.webp 640w`);
 }
 expect(container.textContent).toContain('sold unframed');
 expect(container.querySelector('form,a[href*="checkout"]')).toBeNull();
 expect(container.textContent).toMatch(/Buy 4, get 1 free/i);
});
it('records auditable proportional revenue weights and defers profit/donation calculations',()=>{
 const expected=[[22500,18000,4500,4500],[47500,38000,9500,9500]];
 studioCollectionBundle.options.forEach((bundle,i)=>{
  const [retail,price,savings,weight]=expected[i];
  expect([bundle.retailValueCents,bundle.priceCents,bundle.savingsCents]).toEqual([retail,price,savings]);
  expect(bundle.revenueAllocation.lines.map(l=>l.editionId)).toEqual(studioEditions.map(e=>e.id));
  expect(bundle.revenueAllocation.lines.map(l=>l.weightCents)).toEqual(Array(5).fill(weight));
  expect(bundle.revenueAllocation.lines.reduce((sum,l)=>sum+l.weightCents,0)).toBe(bundle.revenueAllocation.denominatorCents);
  expect(bundle.revenueAllocation.lines.find(l=>l.artworkId==='75-leaves')?.contribution).toMatchObject({percentOfProfit:75,beneficiary:null});
  expect(bundle.revenueAllocation.lines.find(l=>l.artworkId==='a-forest-forgotten')?.contribution).toMatchObject({percentOfProfit:20,beneficiary:'Junglekeepers'});
  expect(bundle.revenueAllocation.lines.find(l=>l.artworkId==='a-forest-forgotten')?.contribution?.appliesTo).toEqual(['original','studio-print','bundle-share']);
  expect(bundle.profitCalculation.status).toBe('blocked-pending-confirmed-expenses');
  expect(bundle.profitCalculation.requiredInputs).toEqual(['productionCosts','paymentFees','fulfillmentExpenses']);
  expect(bundle).not.toHaveProperty('donationAmount');
 });
});

it('opens the selected bundle checkout only when the live status enables bundles', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ mode: 'live', checkout: true, bundles: true })));
  const { container } = render(<MemoryRouter><StudioEditions/></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Choose 12 × 16 inches' }));
  expect(screen.getByText('Buy the Complete Studio Collection')).toBeTruthy();
  expect(screen.queryByLabelText('Promotional code')).toBeNull();
  expect(container.querySelectorAll('.studio-bundle-artworks img')).toHaveLength(5);
});
