import { commandBus, createCqrsMutations } from '@/core/cqrs';

/** Edits the layout store the way the app does, for tests with no React tree. */
// oxlint-disable-next-line local/no-init-time-imported-call -- tests load no chunks, so no import cycle can split this
export const layoutCommands = createCqrsMutations(commandBus);
