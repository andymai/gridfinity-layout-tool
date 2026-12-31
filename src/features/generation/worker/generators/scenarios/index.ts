/**
 * Aggregated scenario definitions for bin generation tests.
 *
 * Each category file exports an array of ScenarioCase objects. The
 * historical categories below preserve their original definition order;
 * new categories are appended to the end of `ALL_SCENARIOS`.
 */
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';

import { dimensions } from './dimensions';
import { baseStyles } from './baseStyles';
import { binStyles } from './binStyles';
import { heightVariations } from './heights';
import { wallThickness } from './wallThickness';
import { compartments } from './compartments';
import {
  scoop,
  scoopTwoVariable,
  scoopSides,
  scoopFlatBase,
  scoopLipInteraction,
  scoopMultiCompartment,
} from './scoops';
import { labelTabs } from './labelTabs';
import { inserts, multipleInserts } from './inserts';
import { solidCutouts } from './solidCutouts';
import { cutoutCorners } from './cutoutCorners';
import { halfSockets } from './halfSockets';
import { slottedVariations } from './slotted';
import { exportMode, largeBin, asymmetric } from './exportAndLarge';
import { combinedFeatures } from './combinedFeatures';
import { integration } from './integration';
import { edgeCases } from './edgeCases';
import { solidMode } from './solidMode';
import { wallCutouts } from './wallCutouts';
import { wallCutoutPaths } from './wallCutoutPaths';
import { cutoutLabelSockets } from './cutoutLabelSockets';
import { cutoutOffset } from './cutoutOffset';
import { groupedScoop } from './groupedScoop';
import { lipWall } from './lipWall';
import { lipTip } from './lipTip';
import { lipNotches } from './lipNotches';
import { scoopMultiSide, scoopSidesDeduped } from './scoopMultiSide';
import { handles } from './handles';
import { honeycombJunction } from './honeycombJunction';
import { customShapes } from './customShape';
import { permutationMatrix } from './permutationMatrix';
import { regressions } from './regressions';
import { solidCutoutMatrix } from './solidCutoutMatrix';
import { pathfinderOps } from './pathfinderOps';
import { lightweight } from './lightweight';
import { spacer } from './spacer';
import { wallLabelSlots } from './wallLabelSlots';
import { lowFront } from './lowFront';
import { floorRaise } from './floorRaise';
import { raisedShapes } from './raisedShapes';
import { raisedShapeFloors } from './raisedShapeFloors';
import { interiorFillet } from './interiorFillet';
import { interiorFilletScoops } from './interiorFilletScoops';
import { slottedFillet } from './slottedFillet';
import { tile } from './tile';
import { trayBottom } from './trayBottom';
import { slideTray } from './slideTray';
import { labelSockets } from './labelSockets';
import { labelTabFillet } from './labelTabFillet';
import { wallPatterns } from './wallPatterns';
import { kumikoComposition } from './kumikoComposition';
import { kumikoPatterns } from './kumikoPatterns';
import { kumikoWrapping } from './kumikoWrapping';
import { dividerPatterns } from './dividerPatterns';
import { floorPatterns } from './floorPatterns';
import { floorTexture } from './floorTexture';
import { wallTexture } from './wallTexture';
import { knifeBlock } from './knifeBlock';
import { openSides } from './openSides';
import { cradle } from './cradle';
import { cutoutRepeatOverlap } from './cutoutRepeatOverlap';
import { cutoutLean } from './cutoutLean';
import { cutoutDepthModes } from './cutoutDepthModes';
import { cutoutIslands } from './cutoutIslands';
import { toolSets } from './toolSets';
import { cutoutEntryEdges } from './cutoutEntryEdges';
import { cutoutFingerAccess } from './cutoutFingerAccess';
import { cutoutSplitPockets } from './cutoutSplitPockets';
import { trapezoidCutouts } from './trapezoidCutouts';
import { variantOverrides } from './variantOverrides';
import { lowProfile } from './lowProfile';
import { nestedChamfers } from './nestedChamfers';
import { pullTab } from './pullTab';
import { slideLid } from './slideLid';
import { movedWalls } from './movedWalls';

export type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';

export const ALL_SCENARIOS: readonly ScenarioCase[] = [
  ...dimensions,
  ...baseStyles,
  ...binStyles,
  ...heightVariations,
  ...wallThickness,
  ...compartments,
  ...scoop,
  ...scoopTwoVariable,
  ...scoopSides,
  ...scoopFlatBase,
  ...scoopLipInteraction,
  ...labelTabs,
  ...inserts,
  ...multipleInserts,
  ...solidCutouts,
  ...cutoutCorners,
  ...halfSockets,
  ...slottedVariations,
  ...exportMode,
  ...largeBin,
  ...asymmetric,
  ...combinedFeatures,
  ...integration,
  ...edgeCases,
  ...solidMode,
  ...wallCutouts,
  ...wallCutoutPaths,
  ...cutoutLabelSockets,
  ...cutoutOffset,
  ...groupedScoop,
  ...lipWall,
  ...lipTip,
  ...lipNotches,
  ...scoopMultiSide,
  ...scoopSidesDeduped,
  ...handles,
  ...honeycombJunction,
  ...customShapes,
  ...permutationMatrix,
  ...regressions,
  ...solidCutoutMatrix,
  ...pathfinderOps,
  ...lightweight,
  ...labelSockets,
  ...wallPatterns,
  ...kumikoPatterns,
  ...kumikoWrapping,
  ...kumikoComposition,
  ...dividerPatterns,
  ...floorPatterns,
  ...floorTexture,
  ...spacer,
  ...tile,
  ...trayBottom,
  ...slideTray,
  ...knifeBlock,
  ...openSides,
  ...cradle,
  ...cutoutRepeatOverlap,
  ...cutoutLean,
  ...variantOverrides,
  ...scoopMultiCompartment,
  ...wallLabelSlots,
  ...lowFront,
  ...floorRaise,
  ...raisedShapes,
  ...raisedShapeFloors,
  ...interiorFillet,
  ...interiorFilletScoops,
  ...slottedFillet,
  ...lowProfile,
  ...nestedChamfers,
  ...pullTab,
  ...slideLid,
  ...cutoutDepthModes,
  ...cutoutEntryEdges,
  ...cutoutFingerAccess,
  ...cutoutSplitPockets,
  ...trapezoidCutouts,
  ...cutoutIslands,
  ...toolSets,
  ...labelTabFillet,
  ...movedWalls,
  ...wallTexture,
];
