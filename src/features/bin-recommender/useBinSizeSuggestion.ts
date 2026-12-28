import { useEffect, useMemo, useState } from 'react';
import { useRetryOnReconnect } from '@/shared/hooks/useRetryOnReconnect';
import { loadBinRecommenderModel } from './loadModel';
import { recommendBinSize, type DrawerDims } from './recommender';
import type { BinRecommenderModel, BinSize, BinSizePrediction } from './types';

const LABEL_SETTLE_MS = 800;

function useLabelSettled(label: string): boolean {
  const [seen, setSeen] = useState({ label, settled: false });
  if (seen.label !== label) setSeen({ label, settled: false });

  useEffect(() => {
    const timer = setTimeout(() => setSeen({ label, settled: true }), LABEL_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [label]);

  return seen.settled && seen.label === label;
}

export function useBinSizeSuggestion(
  label: string,
  drawer: DrawerDims,
  current: BinSize
): BinSizePrediction | null {
  const [model, setModel] = useState<BinRecommenderModel | null>(null);
  const [failed, setFailed] = useState(false);
  // The asset is fetched on demand, not precached, so a first request made
  // offline fails. Without this the effect never runs again and suggestions stay
  // dark for the rest of the session.
  const attempt = useRetryOnReconnect(failed);

  useEffect(() => {
    let cancelled = false;
    loadBinRecommenderModel()
      .then((m) => {
        if (cancelled) return;
        setModel(m);
        setFailed(false);
      })
      .catch(() => {
        // A missing/broken model asset just means no suggestions — stay silent.
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const settled = useLabelSettled(label);
  const trimmed = label.trim();
  const { width: dw, depth: dd, height: dh } = drawer;
  const { width: cw, depth: cd, height: ch } = current;

  return useMemo(() => {
    if (!model || !settled || !trimmed) return null;

    const prediction = recommendBinSize({
      label: trimmed,
      drawer: { width: dw, depth: dd, height: dh },
      model,
    });
    if (prediction?.source !== 'label') return null;

    if (
      prediction.size.width === cw &&
      prediction.size.depth === cd &&
      prediction.size.height === ch
    ) {
      return null;
    }
    return prediction;
  }, [model, settled, trimmed, dw, dd, dh, cw, cd, ch]);
}
