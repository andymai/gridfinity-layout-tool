import { buildPlateProject } from './plateProject';
import type { PlateProjectRequest } from './plateProject';

self.addEventListener('message', ({ data }: MessageEvent<PlateProjectRequest>) => {
  void buildPlateProject(data).then(
    (built) => self.postMessage(built, { transfer: built.ok ? [built.value.data] : [] }),
    () => self.postMessage(null)
  );
});
