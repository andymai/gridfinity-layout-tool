/**
 * Auto-fit surface text on the four walls, outside or inside. Lives in the Text
 * group; the pattern is cleared behind the text, and per-wall gates (slots)
 * apply in the worker.
 */

import { SegmentedControl } from '@/design-system';
import type { TextMode, WallTextFace } from '@/features/bin-designer/types';
import { WALL_TEXT_FACES, WALL_TEXT_SIDES } from '@/features/bin-designer/types';
import { FeatureToggle } from '../FeatureToggle';
import { FeatureTip } from '../../FeatureTip';
import { CompartmentTextInput } from '../LabelTabsSection/CompartmentTextInput';
import { AnchorPicker } from '../../controls/AnchorPicker';
import { CaptionStyleRow, FieldLabel, Hint, TextFinishGrid } from '../shared';
import { useWallTextSection } from './useWallTextSection';

const TEXT_MODE_OPTIONS: readonly TextMode[] = ['engrave', 'emboss', 'through-cut'] as const;

export function WallTextSection() {
  const { state, handlers, t } = useWallTextSection();

  return (
    <FeatureToggle
      label={t('binDesigner.walls.text.heading')}
      checked={state.isWallTextOpen}
      onChange={handlers.toggleWallText}
      disabledReason={state.wallTextDisabledReason}
      badge={
        <FeatureTip
          tip="wallText"
          feature={t('binDesigner.walls.text.heading')}
          detail={t('binDesigner.walls.text.hint')}
        />
      }
      primaryControls={
        <>
          <div className="grid grid-cols-2 gap-2">
            {WALL_TEXT_SIDES.map((side, index) => {
              const sideName = t(`binDesigner.lid.side.${side}`);
              // Picks a face, not a wall, so the wall name stays out of the
              // control's own subtree.
              const faceAria = t('binDesigner.walls.text.faceAria', { side: sideName });
              const insideBlock = state.insideFaceBlocks[side];
              return (
                <div key={side} className="space-y-1">
                  <FieldLabel>{sideName}</FieldLabel>
                  <CompartmentTextInput
                    multiline
                    committedValue={state.wallTexts[side] ?? ''}
                    compartmentId={index}
                    placeholder={t('binDesigner.walls.text.placeholder')}
                    ariaLabel={t('binDesigner.walls.text.sideAria', { side: sideName })}
                    onCommit={handlers.commitWallTextAt}
                  />
                  <SegmentedControl<WallTextFace>
                    aria-label={faceAria}
                    fullWidth
                    size="sm"
                    value={state.wallTextFaces[side]}
                    onChange={(face) => handlers.setWallTextFace(side, face)}
                    options={WALL_TEXT_FACES.map((face) => ({
                      value: face,
                      label: t(`binDesigner.walls.text.face.${face}`),
                      disabled: face === 'inside' && insideBlock !== null,
                    }))}
                  />
                  {insideBlock === 'scoop' && <Hint>{state.insideFaceScoopNote}</Hint>}
                </div>
              );
            })}
          </div>
          {state.insideFaceSolidNote !== undefined && <Hint>{state.insideFaceSolidNote}</Hint>}
          {state.hasAnyWallText && (
            <>
              <CaptionStyleRow
                layer={state.allWallsStyle}
                finish={state.wallTextMode}
                anchor={state.wallTextAnchor}
                onReset={handlers.resetStyle}
              >
                <TextFinishGrid
                  modes={TEXT_MODE_OPTIONS}
                  value={state.wallTextMode}
                  onChange={handlers.setTextMode}
                />
                {state.wallTextMode === 'through-cut' && (
                  <p className="text-label leading-relaxed text-content-tertiary">
                    {t('binDesigner.textMode.throughCutStencilNote')}
                  </p>
                )}
                <div className="space-y-1">
                  <span className="block text-label text-content-tertiary">
                    {t('binDesigner.type.anchor')}
                  </span>
                  {state.anyWallTextInside ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <span className="block text-label text-content-tertiary">
                          {t('binDesigner.walls.text.face.outside')}
                        </span>
                        <AnchorPicker
                          value={state.wallTextAnchor}
                          onChange={handlers.setSurfaceTextAnchor}
                          label={t('binDesigner.walls.text.anchorOutside')}
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="block text-label text-content-tertiary">
                          {t('binDesigner.walls.text.face.inside')}
                        </span>
                        <AnchorPicker
                          value={state.insideTextAnchor}
                          onChange={handlers.setInsideTextAnchor}
                          label={t('binDesigner.walls.text.anchorInside')}
                        />
                      </div>
                    </div>
                  ) : (
                    <AnchorPicker
                      value={state.wallTextAnchor}
                      onChange={handlers.setSurfaceTextAnchor}
                      label={t('binDesigner.walls.text.anchor')}
                    />
                  )}
                </div>
              </CaptionStyleRow>
              <p className="text-label leading-relaxed text-content-tertiary">
                {t('binDesigner.type.secondLineHint')}
              </p>
            </>
          )}
        </>
      }
    />
  );
}
