export type WasmStatus = 'unloaded' | 'loading' | 'ready' | 'error' | 'unsupported';

export type EngineIssue = 'loading' | 'stopped' | 'failed' | 'unsupported';

export function engineIssue(wasmStatus: WasmStatus, engineReady: boolean): EngineIssue | null {
  switch (wasmStatus) {
    case 'unsupported':
      return 'unsupported';
    case 'error':
      return 'failed';
    case 'ready':
      return engineReady ? null : 'stopped';
    case 'unloaded':
    case 'loading':
      return engineReady ? null : 'loading';
  }
}
