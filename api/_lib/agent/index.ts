// The agent tool layer from src/agent, bundled by scripts/build-agent-server.ts
// because api/ cannot resolve the app's `@/` imports. Vitest aliases the
// generated file to the source.
export * from './_generated/server.js';
