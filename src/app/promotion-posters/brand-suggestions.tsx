'use client';

import { useEffect, useState } from 'react';

export function BrandSuggestions({ query }: { query: string }) {
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/promotion-brands?q=' + encodeURIComponent(query.trim()), { signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json() as { rows: { name: string }[] };
        setNames(data.rows.map(row => row.name));
      } catch {
        // Brand entry remains usable during temporary catalogue failures.
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  return <datalist id="promotion-brand-suggestions">{names.map(name=><option key={name} value={name}/>)}</datalist>;
}
