import fs from 'node:fs';
import path from 'node:path';
import { DIAGRAMS } from './diagrams';

const DIAGRAMS_DIR = 'apps/docs/diagrams';

for (const [id, draw] of Object.entries(DIAGRAMS)) {
  fs.writeFileSync(path.join(DIAGRAMS_DIR, `${id}.svg`), draw());
  console.log(`wrote ${DIAGRAMS_DIR}/${id}.svg`);
}
