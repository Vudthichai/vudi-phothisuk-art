/** Owner-approved outreach convention (2026-11-14); never accept arbitrary text. */
const sources = {
  'gallery-outreach': 'email',
  'collector-outreach': 'email',
  email: 'email',
  instagram: 'social',
  tiktok: 'social',
  exhibition: 'qr',
  affiliate: 'referral',
  'retail-partner': 'referral',
} as const;
const campaigns = new Set([
  'forest-flowers-2026',
  'forest-flowers-2026-pittsburgh',
  'forest-flowers-2026-philadelphia',
]);
export type Campaign = {
  campaign_source: keyof typeof sources;
  campaign_medium: (typeof sources)[keyof typeof sources];
  campaign_name: string;
  campaign_content?: string;
};
const keys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const;
export function approvedCampaign(search: string): Campaign | null {
  // Bound parsing work too; oversized or ambiguous inputs fail closed.
  if (search.length > 2048) return null;
  const query = new URLSearchParams(search);
  if (keys.some(key => query.getAll(key).length > 1)) return null;
  const source = query.get('utm_source') as keyof typeof sources | null;
  const campaign = query.get('utm_campaign');
  if (!source || !Object.hasOwn(sources, source) || query.get('utm_medium') !== sources[source] ||
      !campaign || !campaigns.has(campaign)) return null;
  const content = query.get('utm_content');
  if (content !== null) {
    if (source !== 'gallery-outreach' && source !== 'collector-outreach') return null;
    const prefix = source === 'gallery-outreach' ? 'gallery' : 'outreach';
    if (content.length !== prefix.length + 4 || !new RegExp(`^${prefix}-(?!000$)[0-9]{3}$`).test(content)) return null;
  }
  return { campaign_source: source, campaign_medium: sources[source], campaign_name: campaign,
    ...(content !== null ? { campaign_content: content } : {}) };
}
/** Called only AFTER consent. Browser navigation timing retains the document's
 * landing URL across SPA navigation; we do not capture/store queries beforehand. */
export function landingCampaign(): Campaign | null {
  const navigation = performance.getEntriesByType?.('navigation')[0];
  try {
    const landing = new URL(navigation?.name ?? window.location.href);
    if (landing.origin !== window.location.origin) return null;
    return approvedCampaign(landing.search);
  } catch { return null; }
}
