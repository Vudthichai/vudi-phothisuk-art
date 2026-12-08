import { Link } from 'react-router-dom';
import { findCollection } from '../data';
import { ForestPhotograph } from '../forest/ForestPhotograph';
import type { ForestImage } from '../forest/types';
import { studioArtwork, studioBase, studioEditionFor, studioPrintImage, studioPrice, studioProductPath, studioSizes } from '../studio/editions';
import { studioPrimaryImage } from '../studio/gallery';
import exhibitionPhotographs from './exhibition-photographs.json';
import './HomeEditorial.css';

/** Only real, source-verified event derivatives may populate this manifest. No stand-in images. */
export function HomeExhibition() {
  const images = exhibitionPhotographs as ForestImage[];
  if (images.length < 2) return null;
  return <section className="home-editorial home-exhibition" aria-labelledby="home-exhibition-title">
    <div className="home-editorial-copy"><p className="eyebrow">An evening with the work</p><h2 id="home-exhibition-title">Forest &amp; Flowers at Field Day.</h2><p>On December 5, the collection came together with visitors at Field Day in Pittsburgh—an evening of art, conversation, and a closer look.</p><Link className="text-link" to="/exhibitions/">Explore the exhibition</Link></div>
    <div className="home-exhibition-photographs">{images.slice(0,3).map(image=><figure key={image.id}><ForestPhotograph image={image} sizes="(max-width:700px) 44vw, 24vw"/></figure>)}</div>
  </section>;
}
export function HomeSelectedCollections() {
  const selections = [
    { collection:findCollection('oceans')!, slug:'the-oceans', description:'Shorelines, breaking waves, and the movement of water.' },
    { collection:findCollection('regal-collection')!, slug:'sahara', description:'Expressive movement, layered color, and sculptural texture.' },
  ];
  return <section className="home-editorial home-selected" id="home-paintings" aria-labelledby="home-selected-title">
    <header><p className="eyebrow">Further explorations</p><h2 id="home-selected-title">Selected Collections</h2></header>
    <div className="home-selected-grid">{selections.map(({collection,slug,description})=>{
      const artwork=collection.artworks.find(art=>art.slug===slug)!;
      return <article key={collection.slug}><Link className="home-selected-image" to={`/collections/${collection.slug}/`} aria-label={`Explore ${collection.name}`}><img src={artwork.image.src} srcSet={artwork.image.srcSet} width={artwork.image.width} height={artwork.image.height} sizes="(max-width:700px) 86vw, 42vw" loading="lazy" decoding="async" alt={artwork.image.alt}/></Link><h3><Link to={`/collections/${collection.slug}/`}>{collection.name}</Link></h3><p>{description}</p></article>;
    })}</div>
  </section>;
}
export function HomeStudioEditions() {
  const featured=studioEditionFor('mother-nature')!;
  return <section className="home-editorial home-studio" aria-labelledby="home-studio-title">
    <Link className="home-studio-room" to={studioBase+'/'} aria-label="Explore Studio Editions in a space"><ForestPhotograph image={studioPrimaryImage(featured)} sizes="(max-width:700px) 92vw, 46vw"/></Link>
    <div className="home-editorial-copy"><p className="eyebrow">Forest &amp; Flowers · Studio Editions</p><h2 id="home-studio-title">Bring a little nature home.</h2><p>Fine-art reproductions of the original mixed-media paintings. Find a little of the forest for your own space.</p><dl className="home-studio-prices">{studioSizes.map(size=><div key={size.id}><dt>{size.label}</dt><dd>{studioPrice(size.priceCents)}</dd></div>)}</dl><Link className="button-link" to={studioBase+'/'}>Explore Studio Editions <span aria-hidden="true">→</span></Link><p className="home-studio-note">Prints are sold unframed. Framing shown for inspiration.</p></div>
    <div className="home-studio-details" aria-label="Featured Studio Prints">{['mother-nature','ethereal-bloom','tiger-lily'].map(id=>{
      const edition=studioEditionFor(id)!,artwork=studioArtwork(edition);
      return <Link key={id} to={studioProductPath(edition)} aria-label={`Explore ${artwork.title} Studio Print`}><ForestPhotograph image={studioPrintImage(edition)} sizes="(max-width:700px) 27vw, 18vw"/><span>{artwork.title}</span><small>Studio Print</small></Link>;
    })}</div>
  </section>;
}
export function HomeCommissions() {
  return <section className="home-editorial home-commissions" aria-labelledby="home-commissions-title"><div><p className="eyebrow">Commissioned artwork</p><h2 id="home-commissions-title">Something uniquely yours.</h2></div><div><p>A painting for your home, a distinctive commercial space, or a personal story you want to hold onto. Let’s talk about what you have in mind.</p><a className="button-link" href="mailto:vudiphothisukart@gmail.com?subject=Commissioned%20artwork%20inquiry">Start a commission conversation <span aria-hidden="true">→</span></a><p className="home-commission-note">Share a little about your space, the scale, and what inspires you.</p></div></section>;
}
