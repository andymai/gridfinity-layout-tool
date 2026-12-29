const ANSWER_TIMEOUT_MS = 1000;

export function runsThisVersion(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (isSame: boolean): void => {
      clearTimeout(timer);
      port1.close();
      resolve(isSame);
    };
    const timer = setTimeout(() => finish(false), ANSWER_TIMEOUT_MS);
    port1.onmessage = (event: MessageEvent<unknown>) => finish(event.data === __GIT_SHA__);
    worker.postMessage({ type: 'GET_VERSION' }, [port2]);
  });
}
