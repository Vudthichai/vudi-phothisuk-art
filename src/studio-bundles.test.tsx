// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StudioEditions } from './studio/StudioEditions';
import { studioCollectionBundle, studioEditions } from './studio/editions';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it('switches the single bundle photograph, price and savings with the selection', () => {
 const { container } = render(<MemoryRouter><StudioEditions/></MemoryRouter>);
 const bundle = within(container.querySelector<HTMLElement>('.studio-bundle')!);
 expect(bundle.getAllByRole('img')).toHaveLength(1);
 expect(bundle.getByRole('img').getAttribute('src')).toBe('/studio-editions/bundles/9x12-brass-globe-1280.webp');
 expect(bundle.getByText('Save $45')).toBeTruthy();
 fireEvent.click(bundle.getByRole('radio', { name: '12 × 16 inches' }));
 expect(bundle.getByRole('img').getAttribute('src')).toBe('/studio-editions/bundles/12x16-brass-globe-1280.webp');
 expect(bundle.getByText('Individual retail value $475')).toBeTruthy();
 expect(bundle.getByText('Save $95')).toBeTruthy();
 expect(bundle.queryByText(/coming soon/i)).toBeNull();
 expect(bundle.queryByRole('button', { name: 'Order collection' })).toBeNull();
 expect(container.querySelector('form')).toBeNull();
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
  fireEvent.click(screen.getByRole('radio', { name: '12 × 16 inches' }));
  const order = await screen.findByRole('button', { name: 'Order collection' });
  const dialog = container.querySelector('dialog')!;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(order);
  const checkout = within(screen.getByRole('dialog', { name: 'Complete Studio Collection' }));
  expect(checkout.getByText('Five prints · 12 × 16 inches · $380')).toBeTruthy();
  expect(checkout.queryByLabelText('Promotional code')).toBeNull();
  expect(container.querySelectorAll('.studio-bundle img')).toHaveLength(1);
  fireEvent.click(checkout.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});
