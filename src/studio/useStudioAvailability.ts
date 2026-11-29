import { useEffect, useState } from 'react';
import { availabilityPath, parseAvailability, type StudioAvailability } from './availability-model';

function initialAvailability() {
  if (typeof document === 'undefined') return {};
  try {
    return parseAvailability(JSON.parse(document.getElementById('studio-availability')?.textContent ?? '{}'));
  } catch { return {}; }
}

let pending: Promise<StudioAvailability> | undefined;

export function useStudioAvailability(enabled = true, route = '') {
  const [snapshot, setSnapshot] = useState(initialAvailability);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    if (!pending) {
      const request = new AbortController();
      const timer = setTimeout(() => request.abort(), 5000);
      pending = fetch(availabilityPath, { cache: 'no-store', signal: request.signal })
        .then(async response => response.ok ? parseAvailability(await response.json()) : {})
        .catch(() => ({}))
        .finally(() => { clearTimeout(timer); pending = undefined; });
    }
    void pending.then(value => { if (active) setSnapshot(value); });
    return () => { active = false; };
  }, [enabled, route]);
  return snapshot;
}
