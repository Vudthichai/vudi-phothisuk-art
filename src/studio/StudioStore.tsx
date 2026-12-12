import catalog from '../../server/commerce/studio-catalog.json';
import { StudioCart, useStudioCart } from './StudioCart';
import { trackPrint } from '../analytics/tracker';
import { JunglekeepersText } from '../components/JunglekeepersText';
import { StudioGiving, StudioGivingSummary } from './StudioGiving';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { NotFound } from '../pages/Pages';
import { ForestPhotograph } from '../forest/ForestPhotograph';
import { FullscreenArtworkViewer } from '../forest/FullscreenArtworkViewer';
import { studioGallery } from './gallery';
import { ExploreStudioCollection } from './ExploreStudioCollection';
import { EditionCard, StudioEditions } from './StudioEditions';
import { regalStudioEditions, studioArtwork, studioBase, studioEditionFor, studioEditionTerms, studioOriginalPath, studioPrice, studioSizes } from './editions';
import { StudioCheckout, useStudioCheckout } from './StudioCheckout';
import './StudioStore.css';

const printIntroductions: Readonly<Partial<Record<string, string>>> = {
  'mother-nature': 'A fine-art photographic reproduction of Vudi Phothisuk’s original painting, where a goddess hidden in the forest invites a closer look at our relationship with nature.',
  'ethereal-bloom': 'A fine-art photographic reproduction of Vudi Phothisuk’s original painting, where five blossoms offer moments of stillness amid a flowing field of color.',
  'tiger-lily': 'A fine-art photographic reproduction of Vudi Phothisuk’s original painting, with two orange lilies and a sweep of sunset color through evergreen foliage.',
  '75-leaves': "A fine-art photographic reproduction of Vudi Phothisuk's original sculptural mixed-media painting, honoring WWII pilot Wallace N. 'Wally' King and his 75 combat missions.",
  'a-forest-forgotten': 'A fine-art photographic reproduction of Vudi Phothisuk’s original painting, inspired by rainforest conservation and centered on a towering tree glimpsed at close range.',
};
function PrintCraft({ product = false }: { product?: boolean }) {
  return <section className={product ? "studio-editorial" : "studio-editorial studio-listing-craft"}>
    <h2>Crafted for your space.</h2>
    <p>Printed on {studioEditionTerms.paper} to beautifully capture the colors and intricate details of the original artwork.</p>
    <p>{studioEditionTerms.delivery}</p>
    {product && <p className="studio-print-spec">{studioEditionTerms.printSpecification}</p>}
  </section>;
}
function ConsolidatedShipping() {
  return <section className="studio-editorial">
    <h2>More art. Same shipping.</h2>
    <p>Build a collection uniquely yours. Mix and match your favorite artworks and sizes with $12.85 flat-rate shipping on qualifying orders of up to 10 prints within the contiguous United States.</p>
  </section>;
}
function ArtAtScale() {
  return <section className="studio-editorial" id="studio-volume-orders">
    <h2>Art at scale.</h2>
    <p>For interior designers, hospitality spaces, corporate environments and larger collections, please inquire about volume pricing and custom orders.</p>
    <a className="text-link" href="mailto:vudiphothisukart@gmail.com?subject=Studio%20Print%20volume%20inquiry">Inquire about volume orders</a>
  </section>;
}
export function StudioListing() {
  const access = useStudioCheckout(false);
  return <section className="section page studio-store"><nav className="studio-breadcrumbs" aria-label="Studio navigation"><Link to="/available-art/">Available Art</Link><Link to="/collections/forest-and-flowers/">Forest &amp; Flowers</Link></nav><p className="eyebrow">Forest &amp; Flowers</p><h1>Studio Editions</h1><PrintCraft/>{access?.cart && <><ConsolidatedShipping/><StudioCart/></>}<StudioEditions title="Shop individual Studio Prints" listingLink={false} showStatus={false}/><section className="studio-editions studio-regal-listing" id="regal-studio-prints" aria-labelledby="regal-studio-title">
    <header className="studio-section-intro"><img className="studio-regal-mark" src="/brand/msat-floral-192.webp" width="40" height="41" alt="MSAT monogram"/><h2 id="regal-studio-title">The Regal Collection</h2></header>
    <p>Explore three Studio Prints from The Regal Collection. Online ordering is currently unavailable.</p>
    <div className="studio-editions-grid">{regalStudioEditions.map(edition => <EditionCard key={edition.id} edition={edition} showStatus={false}/>)}</div>
  </section><ArtAtScale/></section>;
}
export function StudioProduct() {
  const { productSlug } = useParams();
  const edition = studioEditionFor(productSlug ?? '');
  if (!edition) return <NotFound/>;
  return <Product key={edition.id} edition={edition}/>;
}
function SizeOptions({ size, onSizeChange }: { size: string; onSizeChange: (sizeId: string) => void }) {
  return <fieldset className="studio-size-options studio-size-options-details">
    <legend>Print size</legend>
    {studioSizes.map(option => <label key={option.id}>
      <input type="radio" name="studio-print-size" value={option.id} checked={size === option.id} onChange={() => onSizeChange(option.id)}/>
      <span>{option.label} — {studioPrice(option.priceCents)}</span>
    </label>)}
  </fieldset>;
}
function Product({ edition }: { edition: NonNullable<ReturnType<typeof studioEditionFor>> }) {
  const artwork = studioArtwork(edition);
  const [size, setSize] = useState(studioSizes[0].id);
  const views = studioGallery(edition, size);
  const [viewIndex, setViewIndex] = useState(0);
  const image = views[viewIndex].image;
  const [open, setOpen] = useState(false);
  const selected = studioSizes.find(option => option.id === size)!;
  const access = useStudioCheckout(true, !edition.originalPreview);
  const { lines, setQuantity } = useStudioCart();
  const [added, setAdded] = useState('');
  const checkoutAvailable = !edition.originalPreview && access && (!access.invite || (edition.artworkId === 'mother-nature' && size === '9x12'));
  function selectSize(sizeId: string) {
    const nextSize = studioSizes.find(option => option.id === sizeId);
    if (nextSize && sizeId !== size) trackPrint('select_print_size', edition.artworkId, artwork.title, sizeId, nextSize.priceCents);
    const current = views[viewIndex];
    const next = studioGallery(edition, sizeId).findIndex(view => view.kind === current.kind && view.label === current.label);
    setSize(sizeId);
    setViewIndex(Math.max(0, next));
  }
  const cartAvailable = checkoutAvailable && access.cart;
  const singleCheckout = checkoutAvailable && !access.cart;
  const introduction = printIntroductions[edition.artworkId] ?? 'A fine-art photographic reproduction of the original painting by Vudi Phothisuk.';
  const cartCount = lines.reduce((total, line) => total + line.quantity, 0);
  const cartAtLimit = cartCount >= catalog.consumerCartMaxPrints;

  function addToCart() {
    const count = lines.find(line => line.artwork === edition.artworkId && line.size === size)?.quantity ?? 0;
    if (cartAtLimit) return;
    if (setQuantity(edition.artworkId, size, count + 1, true)) {
      setAdded(`Added ${artwork.title} in ${selected.label}.`);
    }
  }

  return <section className={`section page studio-store studio-product${edition.originalPreview ? " studio-regal-product" : ""}`}>
    <nav className="studio-breadcrumbs" aria-label="Studio navigation">
      <Link to={studioBase + '/'}>Studio Editions</Link>
      <Link to="/available-art/">Available Art</Link>
      <Link to={edition.collection.path}>{edition.collection.title}</Link>
    </nav>
    <div className="studio-product-layout">
      <div className="studio-product-gallery">
        <button type="button" className={`studio-product-image${views[viewIndex].kind === 'clean' ? ' studio-paper-view' : ''}`}
          aria-label={`Enlarge ${artwork.title} ${views[viewIndex].label.toLowerCase()}`} onClick={() => setOpen(true)}>
          <ForestPhotograph image={image} eager sizes="(max-width:700px) 86vw, 52vw"/>
        </button>
        <div className="studio-gallery-caption-row">
          <p className="studio-gallery-caption">{views[viewIndex].label}</p>
          <button type="button" className="text-link studio-inspect" onClick={() => setOpen(true)}>{edition.originalPreview ? 'Enlarge original reference' : 'Inspect print detail'}</button>
        </div>
        {views.length > 1 && <div className="studio-gallery-views" role="group" aria-label="Print views">
          {views.map((view,index) => <button key={view.id} type="button" aria-pressed={index === viewIndex} onClick={() => setViewIndex(index)}>
            <ForestPhotograph image={{...view.image,alt:''}} sizes="100px"/><span>{view.label}</span>
          </button>)}
        </div>}
        {edition.originalPreview && <p className="studio-framing-note">Original painting shown. Final print presentation is pending approval.</p>}
        {!edition.originalPreview && views[viewIndex].kind === 'reference' && <p className="studio-framing-note">{studioEditionTerms.framingDisclosure}</p>}
      </div>
      <div className="studio-product-copy">
        <h1>{artwork.title}</h1>
        <p className="studio-product-designation">{studioEditionTerms.label} · {edition.collection.title}</p>
        <Link className="text-link studio-original-link" to={studioOriginalPath(edition)}>View the original painting</Link>
        <p className="studio-product-price" aria-live="polite"><strong>{studioPrice(selected.priceCents)}</strong></p>
        <p className="studio-product-intro">{introduction}</p>
        <StudioGivingSummary edition={edition}/>
        <SizeOptions size={size} onSizeChange={selectSize}/>
        {edition.originalPreview && <p>Online ordering is currently unavailable.</p>}
        <div className="studio-product-actions">
          {cartAvailable && <>
            <button type="button" className="studio-primary-action" onClick={addToCart}
              disabled={cartAtLimit} aria-describedby={cartAtLimit ? 'studio-add-limit' : undefined}>Add to cart</button>
            <Link className="text-link" to="/studio-editions/#studio-cart">View cart ({cartCount})</Link>
          </>}
          {singleCheckout && <a className="studio-primary-action" href="#studio-print-order">Order this print</a>}
          {cartAvailable && <span className="studio-cart-feedback" role="status">
            {cartAtLimit ? <span id="studio-add-limit">Your cart has reached the {catalog.consumerCartMaxPrints}-print limit. <a href="#studio-volume-orders">Inquire about a larger order</a>.</span> : added}
          </span>}
        </div>
        {!edition.originalPreview && <noscript><p>For ordering assistance, <a className="text-link"
          href={`mailto:vudiphothisukart@gmail.com?subject=${encodeURIComponent(`Studio Print inquiry: ${artwork.title}`)}`}>email the studio</a>.</p></noscript>}
        <PrintCraft product/>
        {singleCheckout && <section id="studio-print-order" className="studio-product-order" aria-label="Order this print" tabIndex={-1}>
          <StudioCheckout artwork={edition.artworkId} title={artwork.title} size={selected} invite={access.invite}/>
        </section>}
        <details className="studio-returns-policy" id="studio-returns-policy">
          <summary>Returns policy</summary>
          <p>All Studio Prints are made to order. All sales are final. Returns or exchanges for change of mind are not accepted. If your print arrives damaged, defective, or incorrect, please contact us within 14 days of delivery so we can arrange an appropriate resolution. This policy does not limit your applicable consumer rights.</p>
        </details>
        {cartAvailable && <ConsolidatedShipping/>}
      </div>
      <section className="studio-product-description" aria-labelledby="studio-description-title">
        <h2 id="studio-description-title">About the original painting</h2>
        <div className="studio-product-story">
          {artwork.description.map(paragraph => <p key={paragraph}><JunglekeepersText text={paragraph}/></p>)}
        </div>
        <StudioGiving edition={edition}/>
      </section>
    </div>
    <div className="studio-product-editorial"><ArtAtScale/></div>
    <ExploreStudioCollection edition={edition}/>
    {open && <FullscreenArtworkViewer title={`${artwork.title} ${edition.originalPreview ? "original painting reference" : "Studio Print"}`} images={views.map(view => view.image)} initialIndex={viewIndex} onClose={() => setOpen(false)}/>}
  </section>;
}
