import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { appColor } from '../api';
import { cachedIconFit, measureIconFit } from './appIconFit';
import './AppIcon.css';

export function AppIcon({ hash, label, size = 36, onResolution }: { hash?: string | null; label: string; size?: number; onResolution?: (hash: string, score: number) => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  // A dropped radio connection must not permanently replace a real icon with a letter.
  // Retry on the next online event, never in a loop for a missing/forbidden icon.
  useEffect(() => {
    if (!failed || hash !== failed) return;
    const retry = () => setFailed(null);
    window.addEventListener('online', retry, { once: true });
    return () => window.removeEventListener('online', retry);
  }, [failed, hash]);
  const imageNode = useRef<HTMLImageElement>(null);
  const [measured, setMeasured] = useState<{ hash: string; node: HTMLImageElement; fit: ReturnType<typeof cachedIconFit> }>();
  const available = hash && hash !== failed && /^[a-f0-9]{64}$/.test(hash) ? hash : null;
  const fit = available ? (measured?.hash === available ? measured.fit : cachedIconFit(available)) : null;
  const ready = Boolean(fit && available && measured?.hash === available && measured.node === imageNode.current);
  const bound = ready && fit && measured?.node;
  const score = bound ? Math.max(1, Math.round(Math.max(bound.naturalWidth, bound.naturalHeight) * (fit?.coverage ?? 0))) : 0;
  useEffect(() => {
    if (hash && onResolution) onResolution(hash, score);
    return () => { if (hash && onResolution) onResolution(hash, 0); };
  }, [hash, score, onResolution]);
  const style = { '--app-icon-default-size': size + 'px', '--app-icon-accent': appColor(label) } as CSSProperties;
  return (
    <span className={'app-icon' + (ready ? ' loaded' : '') + (ready && fit?.darkBackdrop ? ' contrast-backing' : '')} aria-hidden="true" style={style}>
      {!ready && <span className="app-icon-initial">{Array.from(label.trim() || '·')[0].toUpperCase()}</span>}
      {available && fit && (
        <img
          key={available}
          ref={imageNode}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          alt=""
          src={import.meta.env.BASE_URL + 'api/icons/' + available}
          style={{ opacity: ready ? 1 : 0, transform: `translate(${fit.x}%, ${fit.y}%) scale(${fit.scale})` }}
          onLoad={async (event) => {
            const node = event.currentTarget;
            try {
              await node.decode?.();
            } catch {
              if (imageNode.current === node) setFailed(available);
              return;
            }
            if (imageNode.current === node) {
              setMeasured({ hash: available, node, fit: measureIconFit(available, node) });
            }
          }}
          onError={() => setFailed(available)}
        />
      )}
    </span>
  );
}
