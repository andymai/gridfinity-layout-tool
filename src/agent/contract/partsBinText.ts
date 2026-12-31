import {
  LOW_FRONT_LABEL_MIN_HEIGHT_MM,
  LOW_FRONT_MAX_ANGLE_DEG,
  LOW_FRONT_MAX_HEIGHT_MM,
  LOW_FRONT_MIN_ANGLE_DEG,
  LOW_FRONT_MIN_HEIGHT_MM,
  LOW_FRONT_SIDES,
  TEXTURE_PATTERNS,
} from '@/shared/types/bin';

/** What the settings of a parts bin take. A new design has none of them, so its read shows no example. */
export const PARTS_BIN_TEXT = `A parts bin, or hopper bin, has a low front. For one, set lowFront to an object with all of side (${LOW_FRONT_SIDES.join(', ')}), heightMm (the short wall above the floor, ${LOW_FRONT_MIN_HEIGHT_MM} to ${LOW_FRONT_MAX_HEIGHT_MM}) and angleDeg (the slope of the walls beside it, ${LOW_FRONT_MIN_ANGLE_DEG} to ${LOW_FRONT_MAX_ANGLE_DEG}). Its optional label holds swappable label plates in the short wall: {"plates": "wide", "text": "M3 screws"} for one wide plate, or {"plates": "cells"} for a plate on each grid cell with the compartment captions. A front under ${LOW_FRONT_LABEL_MIN_HEIGHT_MM} mm rises to hold a label. A low front rules out a lid and a slant. floorTexture, wallTexture and lid.texture put a relief on that surface: an object with pattern (${TEXTURE_PATTERNS.join(' or ')}), and optionally scale from 0 (fine) to 1 (bold) and straightEdges. wallTexture.sides picks the walls, with true or false for each of left, right, front and back. A wall or a lid top under 2 mm becomes 2 mm thick with its texture, unless the same call sets the thickness. featureColors.bottomAccent set to {"enabled": true, "color": "#333333", "heightMode": "floor"} gives everything up to the top of the floor its own color, with one filament change in the print. A solid or slanted bin has no level floor, so give heightMm there instead of heightMode.`;
