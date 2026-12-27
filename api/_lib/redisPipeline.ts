import type { ChainableCommander } from 'ioredis';

/**
 * Runs a pipeline and returns the value of each command. Throws with `context`
 * when any command failed, because `exec()` alone does not reject for that: it
 * resolves with one error per command, or with null.
 */
export async function execPipeline(
  pipeline: ChainableCommander,
  context: string
): Promise<unknown[]> {
  const results = await pipeline.exec();
  if (results === null) throw new Error(`${context}: redis connection lost`);
  return results.map(([error, value]) => {
    if (error) throw new Error(`${context}: ${error.message}`, { cause: error });
    return value;
  });
}
