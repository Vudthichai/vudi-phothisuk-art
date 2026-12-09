import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { consentKey, productionEligible, privacySignal, readConsent, type Choice } from './config';
import { setTrackingConsent, trackInquiry, trackRoute } from './tracker';
import './Analytics.css';

/** Mounted after page metadata; an empty SSR render preserves hydration. */
export function Analytics() {
  const { pathname } = useLocation();
  const [ready, setReady] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    if (!productionEligible()) return;
    setReady(true);
    const update = () => setChoice(privacySignal() ? 'denied' : readConsent());
    update(); window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, []);
  useEffect(() => {
    if (!ready) return;
    setTrackingConsent(choice === 'granted');
    if (choice === 'granted') trackRoute(pathname);
  }, [choice, pathname, ready]);
  useEffect(() => {
    if (!ready) return;
    const click = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-analytics-artwork]') : null;
      if (target && !event.defaultPrevented && target.getAttribute('href')?.startsWith('mailto:')) {
        trackInquiry(target.dataset.analyticsArtwork!, pathname);
      }
    };
    document.addEventListener('click', click);
    return () => document.removeEventListener('click', click);
  }, [pathname, ready]);
  function choose(value: Choice) {
    // Stop collection synchronously; persistence is optional if storage is blocked.
    const next = privacySignal() ? 'denied' : value;
    setTrackingConsent(next === 'granted');
    try { localStorage.setItem(consentKey, JSON.stringify({ choice: next, time: Date.now() })); } catch { /* session choice still works */ }
    setChoice(next); setSettings(false);
  }
  if (!ready) return null;
  return <>
    <button className="analytics-preferences" type="button" onClick={() => setSettings(open => !open)} aria-expanded={settings || choice === null} aria-controls="analytics-choice">Analytics preferences</button>
    {(choice === null || settings) && <section className="analytics-notice" id="analytics-choice" aria-label="Optional analytics">
      <p>May we use Google Analytics to see which artwork visitors explore? You can decline and keep browsing.</p>
      <details>
        <summary>Privacy details</summary>
        <p>After acceptance, Google Analytics uses cookies and processes device, network, and browsing information. Approved non-personal campaign codes help us understand how visitors found the art. Advertising features stay off.</p>
        <p>We exclude inquiry contents and private URL values. With consent, we may count a verified print purchase and its value. We do not send your name, email, shipping address, or payment details to Google Analytics.</p>
        <p>We store your choice on this device for up to 180 days. You can change it through Analytics preferences. Artwork inquiries remain available if you decline or withdraw consent.</p>
        <p><a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noreferrer">How Google uses site data</a>. For privacy questions, contact <a href="mailto:vudiphothisukart@gmail.com">vudiphothisukart@gmail.com</a>.</p>
      </details>
      {privacySignal() ? <p>Your browser’s privacy signal is respected. Analytics stays off.</p> : <div className="analytics-actions"><button type="button" onClick={() => choose('granted')}>Accept analytics</button><button type="button" onClick={() => choose('denied')}>Decline analytics</button></div>}
      {settings && choice !== null && <button className="analytics-close" type="button" onClick={() => setSettings(false)}>Close preferences</button>}
    </section>}
  </>;
}
