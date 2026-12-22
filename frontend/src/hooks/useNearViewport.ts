import { useEffect, useState } from 'react';

/** True once `element` came near the visible area (and from then on), or when the page is printed. */
export function useNearViewport(element: Element | null, margin = 400): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!element || near) return;
    const show = () => setNear(true);
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && show(), {
      rootMargin: `${margin}px`,
    });
    observer.observe(element);
    window.addEventListener('beforeprint', show);
    return () => {
      observer.disconnect();
      window.removeEventListener('beforeprint', show);
    };
  }, [element, near, margin]);
  return near;
}
