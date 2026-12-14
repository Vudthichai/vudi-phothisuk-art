import { useRef, useState } from 'react';
import { trackPrint } from '../analytics/tracker';
import { contributionCardLine } from './contributions';
import { Link } from 'react-router-dom';
import { studioGallery, studioPrimaryImage } from './gallery';
import { artworkImageDeterrents } from '../forest/artworkImageDeterrents';
import { ForestPhotograph } from '../forest/ForestPhotograph';
import { regalStudioEditions, studioArtwork, studioCollectionBundle, studioEditionFor, studioEditions, studioEditionTerms, studioPrice, studioBase, studioProductPath, studioPrintImage, studioPrintShopLabel, studioSizes, type StudioEdition } from './editions';
import { StudioCheckout, useStudioCheckout } from './StudioCheckout';
import './StudioEditions.css';

const cardImageSizes = '(max-width:700px) 86vw, (max-width:1000px) 40vw, 27vw';
const hoverMedia = '(hover: hover) and (pointer: fine)';
const transparentPixel = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function PrintStartingPrice() {
  return <p className="studio-price-status"><span className="studio-price">Starting at {studioPrice(studioEditionTerms.priceCents)}</span></p>;
}
export function EditionCard({ edition }: { edition: StudioEdition }) {
  const artwork = studioArtwork(edition);
  const path = studioProductPath(edition);
  const lifestyle = studioGallery(edition, '12x16')
    .find(view => view.approval === 'artist-approved' && (view.kind === 'lifestyle' || view.kind === 'reference'))?.image;
  const largestLifestyle = lifestyle?.variants.at(-1);
  return <article className="studio-edition-card" aria-labelledby={`${edition.id}-title`}>
    <Link className={`studio-edition-image${lifestyle ? ' has-lifestyle' : ''}`} to={path} aria-label={`View Studio Print information for ${artwork.title}`}>
      <ForestPhotograph image={studioPrintImage(edition)} sizes={cardImageSizes}/>
      {lifestyle && largestLifestyle && <picture className="studio-card-lifestyle" aria-hidden="true">
        <source media={hoverMedia} sizes={cardImageSizes} srcSet={lifestyle.variants.map(image => `${image.src} ${image.width}w`).join(', ')}/>
        <img {...artworkImageDeterrents} src={transparentPixel} alt="" width={largestLifestyle.width}
          height={largestLifestyle.height} loading="lazy" decoding="async"/>
      </picture>}
    </Link>
    <div className="studio-edition-copy"><h3 id={`${edition.id}-title`}><Link to={path}>{artwork.title}</Link></h3><p className="studio-card-identification">{studioEditionTerms.label}</p><PrintStartingPrice/>{edition.contribution && <p className="studio-card-giving">{contributionCardLine(edition.contribution)}</p>}<Link className="text-link studio-shop-link" to={path}>{edition.pendingPrintPreview ? `View ${artwork.title} Studio Print` : studioPrintShopLabel(artwork.title)}</Link></div>
  </article>;
}
export function RegalStudioPrints({ title = 'The Regal Collection — Studio Prints' }: { title?: string }) {
  return <section className="studio-editions studio-regal-listing" id="regal-studio-prints" aria-labelledby="regal-studio-title">
    <header className="studio-section-intro"><h2 id="regal-studio-title">{title}</h2></header>
    <div className="studio-editions-grid">{regalStudioEditions.map(edition => <EditionCard key={edition.id} edition={edition}/>)}</div>
  </section>;
}

export function StudioEditions({ title = 'Studio Editions', listingLink = true }: { title?: string; listingLink?: boolean }) {
  const { access } = useStudioCheckout(false);
  const [bundleSize, setBundleSize] = useState('');
  const bundleDialog = useRef<HTMLDialogElement>(null);
  const option = studioCollectionBundle.options.find(item => item.sizeId === bundleSize) ?? studioCollectionBundle.options[0];
  const size = studioSizes.find(item => item.id === option.sizeId);
  const bundleEditions = studioCollectionBundle.editionIds.map(id => studioEditions.find(edition => edition.id === id)!);
  function selectBundle(id: string, priceCents: number) {
    const event = bundleSize ? 'select_print_size' : 'view_item';
    trackPrint(event, studioCollectionBundle.id, studioCollectionBundle.title, id, priceCents);
    setBundleSize(id);
  }
  return <section className="studio-editions" id="studio-editions" aria-labelledby="studio-editions-title">
    <header className="studio-section-intro"><h2 id="studio-editions-title">{title}</h2>{listingLink && <Link className="text-link" to={studioBase + '/'}>{studioEditionTerms.shopLabel}</Link>}</header>
    <div className="studio-editions-grid">{studioEditions.map(edition => <EditionCard key={edition.id} edition={edition}/>)}</div>
    <aside className="studio-bundle" aria-labelledby="studio-bundle-title">
      <h3 id="studio-bundle-title">{studioCollectionBundle.title}</h3>
      <div className="studio-bundle-display">
        <figure className="studio-bundle-gallery">
          <ForestPhotograph image={option.galleryWallImage} sizes="(max-width:700px) 86vw, 54vw"/>
          <figcaption>Framing shown for inspiration. Prints arrive unframed.</figcaption>
        </figure>
        <div className="studio-bundle-option">
          <p>All five Forest &amp; Flowers Studio Prints in one size. Buy 4, get 1 free.</p>
          <fieldset className="studio-bundle-sizes">
            <legend>Bundle size</legend>
            {studioCollectionBundle.options.map(choice => <label id={choice.id} key={choice.id}>
              <input type="radio" name="studio-bundle-size" checked={option.sizeId === choice.sizeId}
                onChange={() => selectBundle(choice.sizeId, choice.priceCents)}/>
              <span>{choice.sizeLabel}</span>
            </label>)}
          </fieldset>
          <div aria-live="polite">
            <p className="studio-bundle-retail">Individual retail value {studioPrice(option.retailValueCents)}</p>
            <p className="studio-price-status"><span className="studio-price">{studioPrice(option.priceCents)}</span></p>
            <p className="studio-bundle-savings">Save {studioPrice(option.savingsCents)}</p>
          </div>
          {access?.bundles && <button type="button" className="studio-primary-action" aria-haspopup="dialog" onClick={event => {
            if (!bundleSize) selectBundle(option.sizeId, option.priceCents);
            event.currentTarget.focus();
            bundleDialog.current?.showModal();
          }}>Order collection</button>}
        </div>
      </div>
      {access?.bundles && size && <dialog ref={bundleDialog} className="studio-bundle-dialog studio-product-order" aria-labelledby="studio-bundle-checkout-title">
        <header className="studio-bundle-checkout-header">
          <div>
            <h4 id="studio-bundle-checkout-title">Complete Studio Collection</h4>
            <p>Five prints · {option.sizeLabel} · {studioPrice(option.priceCents)}</p>
          </div>
          <button type="button" className="studio-bundle-close" onClick={() => bundleDialog.current?.close()}>Close</button>
        </header>
        <StudioCheckout artwork={studioCollectionBundle.id} title={studioCollectionBundle.title} size={{...size, priceCents:option.priceCents}} bundleTitles={bundleEditions.map(edition => studioArtwork(edition).title)}/>
        <details id="studio-bundle-returns" className="studio-returns-policy"><summary>Returns policy</summary><p>All Studio Prints are made to order. All sales are final. Returns or exchanges for change of mind are not accepted. If your print arrives damaged, defective, or incorrect, please contact us within 14 days of delivery so we can arrange an appropriate resolution. This policy does not limit your applicable consumer rights.</p></details>
      </dialog>}
    </aside>
  </section>;
}
export function ArtworkStudioEdition({ artworkId }: { artworkId: string }) {
  const edition = studioEditionFor(artworkId);
  if (!edition) return null;
  const artwork = studioArtwork(edition);
  return <section className="studio-edition-panel" id="studio-edition" aria-labelledby="studio-edition-heading">
    <Link to={studioProductPath(edition)} className="studio-preview-image" aria-label={`View Studio Print information for ${artwork.title}`}><ForestPhotograph image={studioPrimaryImage(edition)} sizes="(max-width:700px) 35vw, 200px"/></Link>
    <div><h2 id="studio-edition-heading">{artwork.title} — {studioEditionTerms.label}</h2><PrintStartingPrice/><Link className="text-link" to={studioProductPath(edition)}>{studioPrintShopLabel(artwork.title)}</Link></div>
  </section>;
}
