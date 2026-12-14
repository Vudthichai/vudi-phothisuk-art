import catalog from '../../server/commerce/studio-catalog.json';
import { checkoutAnalytics, trackPrint } from '../analytics/tracker';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { CartLine } from './StudioCart';
import { studioArtwork, studioEditionFor, studioSizes } from './editions';
import type { StudioSize } from './editions';

const endpoint = '/api/studio-print';
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
type CheckoutReview = {
  reviewId: string;
  lines?: Array<CartLine & { unitCents: number }>;
  printCents: number;
  originalPrintCents: number;
  discountCents: number;
  promotionCode?: string;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  expires: number;
};

function isReview(value: CheckoutReview) {
  return /^[a-f0-9-]{36}$/.test(value.reviewId) &&
    [value.printCents, value.originalPrintCents, value.discountCents, value.shippingCents, value.taxCents, value.totalCents, value.expires]
      .every(amount => Number.isSafeInteger(amount) && amount >= 0) &&
    value.originalPrintCents === value.printCents + value.discountCents &&
    (value.discountCents > 0 ? typeof value.promotionCode === 'string' : value.promotionCode === undefined) &&
    value.totalCents === value.printCents + value.shippingCents + value.taxCents;
}

export function useStudioCheckout(allowInvite = true, enabled = true) {
  const inviteRef = useRef<string | undefined>(undefined);
  const [access, setAccess] = useState<{ invite?: string; bundles?: boolean; cart?: boolean; regal?: boolean } | null>(null);
  const [regalDisabled, setRegalDisabled] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const fragment = allowInvite ? /^#studio-test=([a-f0-9]{64})$/.exec(window.location.hash)?.[1] : undefined;
    if (fragment) {
      inviteRef.current = fragment;
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    }
    const invite = inviteRef.current;
    const request = new AbortController();
    void fetch(endpoint + '/status', { signal: request.signal })
      .then(async response => {
        if (!response.ok) return;
        const result = await response.json();
        if (request.signal.aborted) return;
        // The live status endpoint omits the Regal flag when that gate is closed.
        setRegalDisabled(result.checkout === false ||
          (result.checkout === true && result.mode === 'live' && (result.regal === false || result.regal === undefined)));
        if (result.checkout === true && (result.mode === 'live' || (result.mode === 'live-test' && invite))) {
          setAccess(result.mode === 'live-test' ? { invite } : { bundles: result.bundles === true, cart: result.cart === true, regal: result.regal === true });
        }
      })
      .catch(() => {});
    return () => request.abort();
  }, [allowInvite, enabled]);
  return { access, regalDisabled };
}

export function StudioCheckout({ artwork, title, size, invite, bundleTitles, cart }: { artwork: string; title: string; size: StudioSize; invite?: string; bundleTitles?: string[]; cart?: CartLine[] }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [quote, setQuote] = useState<(CheckoutReview & { size: string }) | null>(null);
  const busy = useRef(false);

  const currentQuote = quote?.size === size.id ? quote : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const details = { ...fields, artwork, size: size.id, quantity: 1, country: 'US', ...(cart && { cart }) };
    if (currentQuote && currentQuote.expires <= Date.now()) {
      setQuote(null);
      setError('This order review has expired. Review shipping and tax again.');
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    try {
      const analytics = currentQuote && !invite ? await checkoutAnalytics() : undefined;
      const response = await fetch(endpoint + (currentQuote ? '/checkout' : '/review'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(currentQuote ? { reviewId: currentQuote.reviewId, analytics } : details), invite }),
      });
      if (response.status === 429) {
        setError('Too many requests. Wait a minute and try again.');
        return;
      }
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) setQuote(null);
        setError(result.error || 'Checkout is unavailable. Please try again.');
        return;
      }
      if (!currentQuote) {
        if (!isReview(result)) throw new Error('Invalid checkout review');
        setQuote({ ...result, size: size.id });
        return;
      }
      const checkout = new URL(result.url);
      if (checkout.origin !== 'https://square.link' || checkout.username || checkout.password ||
          !/^\/u\/[a-z\d_-]+$/i.test(checkout.pathname)) throw new Error('Unexpected checkout destination');
      if (!invite && !cart) trackPrint('begin_checkout', artwork, title, size.id, currentQuote.printCents, currentQuote);
      window.location.assign(checkout.href);
    } catch {
      setError('Checkout is unavailable. Please try again.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return <form className="studio-checkout" aria-describedby={cart ? "studio-cart-returns" : bundleTitles ? "studio-bundle-returns" : "studio-returns-policy"} onSubmit={submit} onChange={() => setQuote(null)}>
    <fieldset disabled={pending}>
      <legend>{invite ? 'Private checkout test' : bundleTitles ? 'Buy the Complete Studio Collection' : cart ? 'Checkout' : 'Buy this Studio Print'}</legend>
      <p>{invite ? 'This private checkout uses a real payment.' : 'Standard shipping to eligible addresses in the contiguous U.S.'}</p>
      <div className="studio-checkout-contact">
        <label>Full name <input name="name" autoComplete="name" maxLength={100} required/></label>
        <label>Email <input name="email" type="email" autoComplete="email" maxLength={254} required/></label>
      </div>
      <label>U.S. street address <input name="line1" autoComplete="address-line1" maxLength={100} required/></label>
      <label>Apartment or suite <input name="line2" autoComplete="address-line2" maxLength={100}/></label>
      <div className="studio-checkout-locality">
        <label>City <input name="city" autoComplete="address-level2" maxLength={80} required/></label>
        <label>State abbreviation <input name="state" autoComplete="address-level1" pattern="[A-Za-z]{2}" maxLength={2} required/></label>
        <label>ZIP code <input name="zip" autoComplete="postal-code" inputMode="numeric" pattern="[0-9]{5}(-[0-9]{4})?" maxLength={10} required/></label>
      </div>
      {!invite && !bundleTitles && !Object.hasOwn(catalog.regalArtworks, artwork) && !cart?.some(line => Object.hasOwn(catalog.regalArtworks, line.artwork)) && <label>Promotional code <input name="promotionCode" autoComplete="off" maxLength={32} spellCheck={false}/></label>}
      {currentQuote && bundleTitles && <div><p>Includes one of each artwork in {size.label}</p><ul>{bundleTitles.map(artwork => <li key={artwork}>{artwork}</li>)}</ul></div>}
      {cart && currentQuote?.lines && <ul aria-label="Reviewed prints">{currentQuote.lines.map(line => {
        const edition = studioEditionFor(line.artwork);
        const option = studioSizes.find(size => size.id === line.size);
        return edition && option && <li key={line.artwork + ':' + line.size}>{studioArtwork(edition).title} · {option.label} · {line.quantity} × {usd.format(line.unitCents / 100)}{line.unitCents !== option.priceCents && <> (was {usd.format(option.priceCents / 100)} each)</>}</li>;
      })}</ul>}
      {currentQuote && <dl className="studio-quote" aria-live="polite">
        {currentQuote.promotionCode && <>
          <div><dt>Original print price</dt><dd>{usd.format(currentQuote.originalPrintCents / 100)}</dd></div>
          <div><dt>Discount ({currentQuote.promotionCode})</dt><dd>−{usd.format(currentQuote.discountCents / 100)}</dd></div>
        </>}
        <div><dt>{currentQuote.promotionCode ? 'Discounted print price' : bundleTitles ? 'Collection subtotal' : 'Print subtotal'}</dt><dd>{usd.format(currentQuote.printCents / 100)}</dd></div>
        <div><dt>Standard shipping</dt><dd>{usd.format(currentQuote.shippingCents / 100)}</dd></div>
        <div><dt>Sales tax</dt><dd>{usd.format(currentQuote.taxCents / 100)}</dd></div>
        <div><dt>Total (USD)</dt><dd>{usd.format(currentQuote.totalCents / 100)}</dd></div>
      </dl>}
      {currentQuote && <p>Continue before this quote expires.</p>}
      <button type="submit">
        {pending ? 'Working…' : currentQuote ? 'Continue to Square' : 'Review shipping and total'}
      </button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </form>;
}
