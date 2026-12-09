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
import { StudioEditions } from './StudioEditions';
import { studioArtwork, studioBase, studioEditionFor, studioEditionTerms, studioPrice, studioSizes } from './editions';
import { StudioCheckout, useStudioCheckout } from './StudioCheckout';
import './StudioStore.css';
function PrintCraft() {
  return <section className="studio-editorial">
    <h2>Crafted for your space.</h2>
    <p>Each Studio Print is produced on premium 240gsm lustre photographic paper, bringing to life the rich colors, delicate textures and intricate details of the original artwork.</p>
    <p>Each print arrives unframed, ready for a frame of your choosing.</p>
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
  return <section className="section page studio-store"><nav className="studio-breadcrumbs" aria-label="Studio navigation"><Link to="/available-art">Available Art</Link><Link to="/collections/forest-and-flowers">Forest &amp; Flowers</Link></nav><p className="eyebrow">Forest &amp; Flowers</p><h1>Studio Editions</h1><PrintCraft/>{access?.cart && <><ConsolidatedShipping/><StudioCart/></>}<StudioEditions title="Shop individual Studio Prints" listingLink={false}/><ArtAtScale/></section>;
}
export function StudioProduct() {
  const { productSlug } = useParams();
  const edition = studioEditionFor(productSlug ?? '');
  if (!edition) return <NotFound/>;
  return <Product key={edition.id} edition={edition}/>;
}
function SizeOptions({ size, placement, onSizeChange }: { size: string; placement: 'gallery' | 'details'; onSizeChange: (sizeId: string) => void }) {
  return <fieldset className={`studio-size-options studio-size-options-${placement}`}><legend>Print size</legend>{studioSizes.map(option => <label key={option.id}><input type="radio" name={`print-size-${placement}`} value={option.id} checked={size === option.id} onChange={() => onSizeChange(option.id)}/><span>{option.label} — {studioPrice(option.priceCents)}</span></label>)}</fieldset>;
}
function Product({ edition }: { edition: NonNullable<ReturnType<typeof studioEditionFor>> }) {
  const artwork = studioArtwork(edition);
  const [size, setSize] = useState(studioSizes[0].id);
  const views = studioGallery(edition, size);
  const [viewIndex, setViewIndex] = useState(0);
  const image = views[viewIndex].image;
  const [open, setOpen] = useState(false);
  const selected = studioSizes.find(option => option.id === size)!;
  const access = useStudioCheckout();
  const { lines, setQuantity } = useStudioCart();
  const [added, setAdded] = useState('');
  const checkoutAvailable = access && (!access.invite || (edition.artworkId === 'mother-nature' && size === '9x12'));
  function selectSize(sizeId: string) {
    const nextSize = studioSizes.find(option => option.id === sizeId);
    if (nextSize && sizeId !== size) trackPrint('select_print_size', edition.artworkId, artwork.title, sizeId, nextSize.priceCents);
    const current = views[viewIndex];
    const next = studioGallery(edition, sizeId).findIndex(view => view.kind === current.kind && view.label === current.label);
    setSize(sizeId);
    setViewIndex(Math.max(0, next));
  }
  return <section className="section page studio-store">
    <nav className="studio-breadcrumbs" aria-label="Studio navigation"><Link to={studioBase + '/'}>Studio Editions</Link><Link to="/available-art">Available Art</Link><Link to="/collections/forest-and-flowers">Forest &amp; Flowers</Link></nav>
    <div className="studio-product-layout"><div className="studio-product-gallery"><button type="button" className={`studio-product-image${views[viewIndex].kind === 'clean' ? ' studio-paper-view' : ''}`} aria-label={`Enlarge ${artwork.title} ${views[viewIndex].label.toLowerCase()}`} onClick={() => setOpen(true)}><ForestPhotograph image={image} eager sizes="(max-width:700px) 86vw, 52vw"/></button><p className="studio-gallery-caption">{views[viewIndex].label}{views[viewIndex].kind !== 'clean' && ` · ${selected.label}`}</p><SizeOptions size={size} placement="gallery" onSizeChange={selectSize}/><p className="studio-framing-note">Prints are sold unframed.{views[viewIndex].kind === 'reference' && ' Room view and framing are illustrative.'}</p><button type="button" className="text-link studio-inspect" onClick={() => setOpen(true)}>Inspect print detail</button>{views.length > 1 && <div className="studio-gallery-views" role="group" aria-label="Print views">{views.map((view,index) => <button key={view.id} type="button" aria-pressed={index === viewIndex} onClick={() => setViewIndex(index)}><ForestPhotograph image={{...view.image,alt:''}} sizes="100px"/><span>{view.label}</span></button>)}</div>}</div>
      <div className="studio-product-copy"><h1>{artwork.title}</h1><p className="studio-product-designation">Studio Print · Forest &amp; Flowers</p><p className="studio-product-price"><strong>{studioPrice(selected.priceCents)}</strong><span>Selected size · {checkoutAvailable ? 'Available to order' : studioEditionTerms.status}</span></p><StudioGivingSummary edition={edition}/>
        <SizeOptions size={size} placement="details" onSizeChange={selectSize}/>
        <p className="studio-size-note" aria-live="polite">{selected.label} — {studioPrice(selected.priceCents)} · {checkoutAvailable ? 'Available to order' : studioEditionTerms.status}</p>
        <p>Unsigned, open-edition reproduction by Vudi Phothisuk. {studioEditionTerms.ordering} Online checkout requires JavaScript.</p>
        <details className="studio-returns-policy" id="studio-returns-policy" open={Boolean(checkoutAvailable) || undefined}>
          <summary>Returns policy</summary>
          <p>All Studio Prints are made to order. All sales are final. Returns or exchanges for change of mind are not accepted. If your print arrives damaged, defective, or incorrect, please contact us within 14 days of delivery so we can arrange an appropriate resolution. This policy does not limit your applicable consumer rights.</p>
        </details>
        {checkoutAvailable && access.cart && <>
          <ConsolidatedShipping/>
          <button type="button" onClick={() => {
            const count = lines.find(line => line.artwork === edition.artworkId && line.size === size)?.quantity ?? 0;
            if (count < 10000) {
              setQuantity(edition.artworkId, size, count + 1);
              setAdded(`Added ${artwork.title} in ${selected.label}.`);
            }
          }}>Add to cart</button>
          {' '}<Link className="text-link" to="/studio-editions/#studio-cart">View cart ({lines.reduce((sum, line) => sum + line.quantity, 0)})</Link>
          <p role="status">{added}</p>
        </>}
        {checkoutAvailable && !access.cart && <StudioCheckout artwork={edition.artworkId} title={artwork.title} size={selected} invite={access.invite}/>}
        <PrintCraft/>
        <ArtAtScale/>
        <section className="studio-product-description" aria-labelledby="studio-description-title"><h2 id="studio-description-title">About the original painting</h2>{artwork.description.slice(0,2).map(paragraph => <p key={paragraph}><JunglekeepersText text={paragraph}/></p>)}<p>A fine-art reproduction of the original mixed-media painting.</p></section>
        <StudioGiving edition={edition}/>
        <Link className="text-link" to={`/collections/forest-and-flowers/${artwork.slug}/`}>View the original artwork</Link>
      </div>
    </div>
    <ExploreStudioCollection edition={edition}/>
    {open && <FullscreenArtworkViewer title={`${artwork.title} Studio Print`} images={views.map(view => view.image)} initialIndex={viewIndex} onClose={() => setOpen(false)}/>}
  </section>;
}
