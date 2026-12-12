import { regalStudioEditions, studioEditions, type StudioEdition } from './editions';
import { EditionCard } from './StudioEditions';

export function ExploreStudioCollection({ edition }: { edition: StudioEdition }) {
  return <section className="studio-explore" aria-labelledby="studio-explore-title">
    <h2 id="studio-explore-title">Explore the Collection</h2>
    <div className="studio-explore-grid">{(edition.pendingPrintPreview ? regalStudioEditions : studioEditions).filter(item => item.id !== edition.id && item.collection.path === edition.collection.path).map(item =>
      <EditionCard key={item.id} edition={item} showStatus={!edition.pendingPrintPreview}/>)}</div>
  </section>;
}
