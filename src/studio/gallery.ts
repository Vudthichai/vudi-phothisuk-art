import exactGalleryImages from './exact-gallery-images.json';
import sizeGalleryImages from './size-gallery-images.json';
import regalLifestyleImages from './regal-lifestyle-images.json';
import type { ForestImage } from '../forest/types';
import { studioPrintImage, studioSizes, type StudioEdition } from './editions';
export type StudioGalleryView = {
  id: string;
  kind: 'clean' | 'framed' | 'lifestyle' | 'detail' | 'reference';
  label: string;
  image: ForestImage;
  approval: 'pending' | 'artist-approved' | 'approved-print-composite';
  /** Proportions computed from a declared mockup scale, not a measured real room. */
  modeledSizeIds?: readonly string[];
  /** Required review evidence before any claim of physical room scale. */
  verifiedSizeIds?: readonly string[];
};
/** Artist-reviewed exact-room composites; retired generic scenes are not loaded. */
const approvedImages = exactGalleryImages as Record<string, ForestImage>;
const sizedImages = sizeGalleryImages as Record<string, Record<string, ForestImage>>;
const regalImages = regalLifestyleImages as Record<string, Record<string, ForestImage>>;
export const additionalStudioViews: Partial<Record<string, readonly StudioGalleryView[]>> = {};
export function studioGallery(edition: StudioEdition, sizeId = studioSizes[0].id): readonly StudioGalleryView[] {
  const supplied = (additionalStudioViews[edition.id] ?? []).filter(view => view.approval === 'artist-approved' && (!['framed','lifestyle'].includes(view.kind) || view.verifiedSizeIds?.includes(sizeId)));
  if (edition.pendingPrintPreview) {
    const lifestyle = regalImages[edition.artworkId]?.[sizeId];
    const views: StudioGalleryView[] = [];
    if (lifestyle) {
      views.push({ id: lifestyle.id, kind: 'lifestyle', label: 'In a Space',
        image: lifestyle, approval: 'artist-approved', verifiedSizeIds: [sizeId] });
    }
    return [...views, { id: edition.pendingPrintPreview.id, kind: 'clean', label: 'Clean Print View',
      image: edition.pendingPrintPreview, approval: 'artist-approved' }, ...supplied];
  }
  const image = sizeId === '12x16' ? studioPrimaryImage(edition) : sizedImages[edition.artworkId]?.[sizeId];
  if (!image) throw new Error(`Missing size-specific gallery composite: ${edition.artworkId}/${sizeId}`);
  return [{ id:`${edition.id}-room-${sizeId}`, kind:'reference', label:'In a Space', image, approval:sizeId === '12x16' ? 'artist-approved' : 'approved-print-composite', modeledSizeIds:[sizeId] },
    { id:`${edition.id}-clean`, kind:'clean', label:'Clean Print View', image:studioPrintImage(edition), approval:'artist-approved' }, ...supplied];
}
// Keep reviewed collection-card/sharing imagery unchanged; only the product gallery varies by size.
export function studioPrimaryImage(edition: StudioEdition) { return edition.pendingPrintPreview ?? approvedImages[edition.artworkId]; }
