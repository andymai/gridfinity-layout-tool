import { useEffect } from 'react';
import { create } from 'zustand';
import { useMutations } from '@/shared/contexts';
import type { Mutations } from '@/shared/contexts';

/**
 * The layout tree's mutations, for the dock that sits outside that tree.
 * In a shared live room only the room's provider writes changes that the
 * others see, so Apply must go through it and not through the local default.
 */
export const useMutationsRelay = create<{ readonly mutations: Mutations | null }>(() => ({
  mutations: null,
}));

/** Rendered inside the layout tree's provider: it hands that provider's mutations to the dock. */
export function MutationsRelay(): null {
  const mutations = useMutations();
  useEffect(() => {
    useMutationsRelay.setState({ mutations });
    return () => {
      if (useMutationsRelay.getState().mutations === mutations) {
        useMutationsRelay.setState({ mutations: null });
      }
    };
  }, [mutations]);
  return null;
}
