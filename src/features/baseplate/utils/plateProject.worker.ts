import { buildPlateProject } from './plateProject';
import type { PlateProjectRequest } from './plateProject';

self.addEventListener('message', ({ data }: MessageEvent<PlateProjectRequest>) => {
  void buildPlateProject(data).then(
    (project) => self.postMessage(project, { transfer: [project.data] }),
    () => self.postMessage(null)
  );
});
