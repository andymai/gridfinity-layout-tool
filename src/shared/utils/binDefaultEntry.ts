import { create } from 'zustand';

/**
 * Whether the open design can become the default for new bins. The designer
 * sets it for the command palette, which cannot import that feature.
 */
export const useBinDefaultEntry = create<{ readonly canSet: boolean }>()(() => ({
  canSet: false,
}));
