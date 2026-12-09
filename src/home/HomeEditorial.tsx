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
