'use client';

import type { PetTheme } from '@/lib/pets';

export function readEffectiveTheme(): PetTheme {
  if (typeof window === 'undefined') return 'dark';
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  const content = meta?.content?.trim().toLowerCase() ?? 'light dark';
  if (content === 'dark') return 'dark';
  if (content === 'light') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function subscribeEffectiveTheme(onChange: () => void): () => void {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', onChange);

  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  const observer = meta ? new MutationObserver(onChange) : null;
  if (meta && observer) {
    observer.observe(meta, {
      attributes: true,
      attributeFilter: ['content'],
    });
  }

  return () => {
    mq.removeEventListener('change', onChange);
    observer?.disconnect();
  };
}
