export type InitStep = 'loaded' | 'download' | 'compile' | 'fonts';

export interface ScriptAnswer {
  readonly status: number;
  readonly server: string;
  readonly mitigated: string | null;
}

export class WorkerStartError extends Error {
  readonly lastStep: InitStep | 'none';
  readonly script: ScriptAnswer | undefined;

  constructor(message: string, lastStep: InitStep | 'none', script?: ScriptAnswer) {
    super(message);
    this.lastStep = lastStep;
    this.script = script;
  }
}

export class WorkerScriptError extends WorkerStartError {
  constructor(message: string) {
    super(message, 'none');
  }
}
