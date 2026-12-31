import type { Shot } from '../session';
import { ASK_AI } from './askAi';
import { BASEPLATES_PRINTING } from './baseplatesPrinting';
import { CONCEPTS } from './concepts';
import { CUTOUTS } from './cutouts';
import { DESIGNER_BODY } from './designerBody';
import { DESIGNER_DETAILS } from './designerDetails';
import { GETTING_STARTED } from './gettingStarted';
import { LAYOUTS } from './layouts';
import { OVERVIEW } from './overview';
import { RECIPES } from './recipes';
import { SHARING_SETTINGS } from './sharingSettings';
import { STEPPED_STACK } from './steppedStack';

export const SHOTS: readonly Shot[] = [
  ...OVERVIEW,
  ...GETTING_STARTED,
  ...ASK_AI,
  ...CONCEPTS,
  ...LAYOUTS,
  ...STEPPED_STACK,
  ...DESIGNER_BODY,
  ...DESIGNER_DETAILS,
  ...CUTOUTS,
  ...BASEPLATES_PRINTING,
  ...SHARING_SETTINGS,
  ...RECIPES,
];
