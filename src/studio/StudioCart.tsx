import catalog from '../../server/commerce/studio-catalog.json';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { StudioCheckout } from './StudioCheckout';
import { studioArtwork, studioEditionFor, studioPrice, studioSizes } from './editions';

export type CartLine = { artwork: string; size: string; quantity: number };
const storageKey = 'studio-print-cart-v1';
const ready = (line: CartLine) => studioEditionFor(line.artwork) && studioSizes.some(size => size.id === line.size) &&
  Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 10000;

function readCart(): CartLine[] {
  try {
    const values = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(values) ? values.filter(line => line && ready(line)).slice(0, 10) : [];
  } catch { return []; }
}

export function useStudioCart() {
  const [lines, setLines] = useState<CartLine[]>([]);
  useEffect(() => {
    const restore = () => setLines(readCart());
    restore();
    window.addEventListener('storage', restore);
    return () => window.removeEventListener('storage', restore);
  }, []);
  function setQuantity(artwork: string, size: string, quantity: number, enforceConsumerLimit = false) {
    const current = readCart();
    const updated = current.filter(line => line.artwork !== artwork || line.size !== size);
    if (quantity > 0) updated.push({ artwork, size, quantity });
    if (enforceConsumerLimit && updated.reduce((total, line) => total + line.quantity, 0) > catalog.consumerCartMaxPrints) {
      setLines(current);
      return false;
    }
    setLines(updated);
    try { localStorage.setItem(storageKey, JSON.stringify(updated)); } catch { /* storage may be unavailable */ }
    return true;
  }
  return { lines, setQuantity };
}

export function StudioCart() {
  const { lines, setQuantity } = useStudioCart();
  const count = lines.reduce((total, line) => total + line.quantity, 0);
  const merchandise = lines.reduce((total, line) => total + line.quantity * studioSizes.find(size => size.id === line.size)!.priceCents, 0);
  return <section id="studio-cart" className="studio-cart" aria-labelledby="studio-cart-title">
    <h2 id="studio-cart-title">Studio Print cart</h2>
    {lines.length ? <>
      <ul>{lines.map(line => {
        const artwork = studioArtwork(studioEditionFor(line.artwork)!);
        const size = studioSizes.find(item => item.id === line.size)!;
        const name = artwork.title + ' · ' + size.label;
        return <li key={line.artwork + ':' + line.size}>
          <div><Link to={`/studio-editions/${line.artwork}/`}>{artwork.title}</Link><br/>{size.label} · {studioPrice(size.priceCents)} each</div>
          <label>Quantity <input type="number" min="1" max="10000" step="1" inputMode="numeric"
            aria-label={'Quantity for ' + name} value={line.quantity} onChange={event => {
              const value = event.target.valueAsNumber;
              if (Number.isInteger(value) && value >= 1 && value <= 10000) setQuantity(line.artwork, line.size, value);
            }}/></label>
          <span>{studioPrice(size.priceCents * line.quantity)}</span>
          <button type="button" className="text-link" aria-label={'Remove ' + name}
            onClick={() => setQuantity(line.artwork, line.size, 0)}>Remove</button>
        </li>;
      })}</ul>
      <p>Merchandise subtotal · {studioPrice(merchandise)}</p>
      <details id="studio-cart-returns" className="studio-returns-policy">
        <summary>Returns policy</summary>
        <p>All Studio Prints are made to order. All sales are final. Returns or exchanges for change of mind are not accepted. If your print arrives damaged, defective, or incorrect, please contact us within 14 days of delivery so we can arrange an appropriate resolution. This policy does not limit your applicable consumer rights.</p>
      </details>
      {count > catalog.consumerCartMaxPrints && <p role="status">For more than {catalog.consumerCartMaxPrints} prints, request a bulk quote.</p>}
      {count <= catalog.consumerCartMaxPrints && <StudioCheckout key={JSON.stringify(lines)} artwork="studio-cart" title="Studio Print cart"
        size={studioSizes[0]} cart={lines}/>}
    </> : <p>Your cart is empty. Choose a print and size below.</p>}
    <p><a className="text-link" href="#studio-editions">Continue shopping</a></p>
    <p><a className="text-link" href="#studio-volume-orders">Request a bulk quote</a></p>
  </section>;
}
