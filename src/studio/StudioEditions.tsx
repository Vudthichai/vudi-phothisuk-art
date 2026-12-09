import { useState } from 'react';
import { trackPrint } from '../analytics/tracker';
import { contributionCardLine } from './contributions';
import { Link } from 'react-router-dom';
import { studioGallery, studioPrimaryImage } from './gallery';
import { ForestPhotograph } from '../forest/ForestPhotograph';
import { studioArtwork, studioCollectionBundle, studioEditionFor, studioEditions, studioEditionTerms, studioPrice, studioBase, studioProductPath, studioSizes, type StudioEdition } from './editions';
import { StudioCheckout, useStudioCheckout } from './StudioCheckout';
import './StudioEditions.css';

function PriceStatus({ available = false }: { available?: boolean }) {
  return <p className="studio-price-status"><span className="studio-price">Starting at {studioPrice(studioEditionTerms.priceCents)}</span><span aria-hidden="true">—</span><span className="studio-status">{available ? 'Available to order' : studioEditionTerms.status}</span></p>;
}
export function EditionCard({ edition, identifyPrint = true, available = false }: { edition: StudioEdition; identifyPrint?: boolean; available?: boolean }) {
  const artwork = studioArtwork(edition);
  const path = studioProductPath(edition);
  const lifestyle = studioGallery(edition).find(view => view.kind === 'lifestyle');
  return <article className="studio-edition-card" aria-labelledby={`${edition.id}-title`}>
    <Link className={`studio-edition-image${lifestyle ? ' has-lifestyle' : ''}`} to={path} aria-label={`View Studio Edition information for ${artwork.title}`}>
      <ForestPhotograph image={studioPrimaryImage(edition)} sizes="(max-width:700px) 86vw, (max-width:1000px) 40vw, 27vw"/>{lifestyle && <span className="studio-card-lifestyle" aria-hidden="true"><ForestPhotograph image={{...lifestyle.image,alt:''}} sizes="(max-width:700px) 86vw, 27vw"/></span>}
    </Link>
    <div className="studio-edition-copy"><h3 id={`${edition.id}-title`}><Link to={path}>{artwork.title}</Link></h3>{identifyPrint && <p className="studio-card-identification">Studio Print</p>}<PriceStatus available={available}/>{edition.contribution && <p className="studio-card-giving">{contributionCardLine(edition.contribution)}</p>}<Link className="text-link studio-shop-link" to={path}>Shop {artwork.title} Studio Print</Link></div>
  </article>;
}
export function StudioEditions({ title = 'Studio Editions', listingLink = true }: { title?: string; listingLink?: boolean }) {
  const access = useStudioCheckout(false);
  const available = Boolean(access && !access.invite);
  const [bundleSize, setBundleSize] = useState('');
  const option = studioCollectionBundle.options.find(item => item.sizeId === bundleSize);
  const size = studioSizes.find(item => item.id === bundleSize);
  const bundleEditions = studioCollectionBundle.editionIds.map(id => studioEditions.find(edition => edition.id === id)!);
  function selectBundle(id: string, priceCents: number) {
    const event = bundleSize ? 'select_print_size' : 'view_item';
    trackPrint(event, studioCollectionBundle.id, studioCollectionBundle.title, id, priceCents);
    setBundleSize(id);
  }
  return <section className="studio-editions" id="studio-editions" aria-labelledby="studio-editions-title">
    <header className="studio-section-intro"><h2 id="studio-editions-title">{title}</h2>{listingLink && <Link className="text-link" to={studioBase + '/'}>Shop all individual Studio Prints</Link>}</header>
    {listingLink && <p>Individual Studio Prints are offered online and made to order. Choose a print and size to check current ordering availability.</p>}
    <div className="studio-editions-grid">{studioEditions.map(edition => <EditionCard key={edition.id} edition={edition} available={available}/>)}</div>
    <aside className="studio-bundle" aria-labelledby="studio-bundle-title">
      <h3 id="studio-bundle-title">{studioCollectionBundle.title}</h3>
      <p>{access?.bundles ? 'Made to order in two sizes.' : 'Collection bundles are coming soon. Shop the individual Studio Prints above.'}</p>
      <p>Five artworks. One collection. Bring the world of Forest &amp; Flowers into your home.</p>
      <ul className="studio-bundle-artworks">{bundleEditions.map(edition => <li key={edition.id}><Link to={studioProductPath(edition)} aria-label={`View Studio Edition information for ${studioArtwork(edition).title}`}><ForestPhotograph image={studioPrimaryImage(edition)} sizes="(max-width:700px) 26vw, 17vw"/><span>{studioArtwork(edition).title}</span></Link></li>)}</ul>
      <p>Five unsigned, open-edition prints by Vudi Phothisuk. All five are the same size and sold unframed.</p>
      {studioCollectionBundle.galleryWallImage && <figure className="studio-bundle-gallery"><ForestPhotograph image={studioCollectionBundle.galleryWallImage} sizes="86vw"/></figure>}
      <div className="studio-bundle-options">{studioCollectionBundle.options.map(option => <section className="studio-bundle-option" key={option.id} aria-labelledby={option.id}>
        <h4 id={option.id}>{option.sizeLabel.replace(' inches', '')} Collection Bundle</h4>
        <p>Buy 4, get 1 free. Includes all five Forest &amp; Flowers Studio Prints in {option.sizeLabel}.</p>
        <p className="studio-bundle-retail">Individual retail value: {studioPrice(option.retailValueCents)}</p>
        <p className="studio-price-status"><span className="studio-price">{studioPrice(option.priceCents)}</span><span aria-hidden="true">—</span><span className="studio-status">{access?.bundles ? 'Available to order' : option.status}</span></p>
        <p className="studio-bundle-savings">Save {studioPrice(option.savingsCents)}</p>
        {access?.bundles && <button type="button" aria-pressed={bundleSize === option.sizeId} onClick={() => selectBundle(option.sizeId, option.priceCents)}>Choose {option.sizeLabel}</button>}
      </section>)}</div>
      {access?.bundles && option && size && <>
        <details id="studio-bundle-returns"><summary>Returns policy</summary><p>All Studio Prints are made to order. All sales are final. Returns or exchanges for change of mind are not accepted. If your print arrives damaged, defective, or incorrect, please contact us within 14 days of delivery so we can arrange an appropriate resolution. This policy does not limit your applicable consumer rights.</p></details>
        <StudioCheckout artwork={studioCollectionBundle.id} title={studioCollectionBundle.title} size={{...size, priceCents:option.priceCents}} bundleTitles={bundleEditions.map(edition => studioArtwork(edition).title)}/>
      </>}
    </aside>
  </section>;
}
export function ArtworkStudioEdition({ artworkId }: { artworkId: string }) {
  const edition = studioEditionFor(artworkId);
  if (!edition) return null;
  const artwork = studioArtwork(edition);
  return <section className="studio-edition-panel" id="studio-edition" aria-labelledby="studio-edition-heading">
    <Link to={studioProductPath(edition)} className="studio-preview-image" aria-label={`View ${artwork.title} Studio Edition`}><ForestPhotograph image={studioPrimaryImage(edition)} sizes="(max-width:700px) 35vw, 200px"/></Link>
    <div><p className="eyebrow">Also available as a print</p><h2 id="studio-edition-heading">{artwork.title} — Studio Edition</h2><PriceStatus/><Link className="text-link" to={studioProductPath(edition)}>Shop {artwork.title} Studio Print</Link></div>
  </section>;
}
