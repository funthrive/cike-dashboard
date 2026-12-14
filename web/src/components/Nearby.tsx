import { useEffect, useRef, useState, type ReactNode } from 'react';

// Delay Leaflet, terrain tiles and track reconstruction on phones until the
// map is close to the viewport. Once opened, keep the user's map state.
export function Nearby({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(typeof IntersectionObserver === 'undefined');
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shown || !target.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          setShown(true);
        }
      },
      { rootMargin: '220px 0px' }
    );
    observer.observe(target.current);
    return () => observer.disconnect();
  }, [shown]);
  return shown ? <>{children}</> : <div className="map-pending" aria-hidden="true" ref={target} />;
}
