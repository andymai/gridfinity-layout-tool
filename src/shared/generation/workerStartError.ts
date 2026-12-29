export type InitStep = 'loaded' | 'download' | 'compile' | 'fonts';
export type LastStep = InitStep | 'none';

export interface ScriptAnswer {
  readonly status: number;
  readonly server: string;
  readonly mitigated: string | null;
}

export class WorkerStartError extends Error {
  readonly lastStep: LastStep;
  readonly firstTryStep?: LastStep;
  readonly script?: ScriptAnswer;

  constructor(message: string, lastStep: LastStep, firstTryStep?: LastStep, script?: ScriptAnswer) {
    super(message);
    this.lastStep = lastStep;
    this.firstTryStep = firstTryStep;
    this.script = script;
  }
}

export class WorkerScriptError extends WorkerStartError {}
