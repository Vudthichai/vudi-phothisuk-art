import { Link } from 'react-router-dom';
import { ForestPhotograph } from '../forest/ForestPhotograph';
import type { ForestImage } from '../forest/types';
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
export function HomeCommissions() {
  return <section className="home-editorial home-commissions" aria-labelledby="home-commissions-title"><div><p className="eyebrow">Commissioned artwork</p><h2 id="home-commissions-title">Something uniquely yours.</h2></div><div><p>A painting for your home, a distinctive commercial space, or a personal story you want to hold onto. Let’s talk about what you have in mind.</p><a className="button-link" href="mailto:vudiphothisukart@gmail.com?subject=Commissioned%20artwork%20inquiry">Start a commission conversation <span aria-hidden="true">→</span></a><p className="home-commission-note">Share a little about your space, the scale, and what inspires you.</p></div></section>;
}
