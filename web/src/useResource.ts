import { copy } from './translations';
import { useEffect, useState } from 'react';
import { api, errorKey } from './api';

// State belongs to a single path. Never show the previous day under a new date.
export function useResource<T>(path: string | null) {
  const [revision, setRevision] = useState(0);
  const key = path + ':' + revision;
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort('timeout'), 45000);
    let active = true;
    api<T>(path, { signal: controller.signal })
      .then((data) => {
        if (active) setState({ key, data });
      })
      .catch((e) => {
        if (active) setState({ key, error: controller.signal.aborted ? "加载超时，请重试" : errorKey(e) });
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [path, key]);
  return {
    data: state?.key === key ? state.data : undefined,
    error: state?.key === key && state.error ? copy(state.error) : undefined,
    retry: () => setRevision((n) => n + 1),
  };
}
