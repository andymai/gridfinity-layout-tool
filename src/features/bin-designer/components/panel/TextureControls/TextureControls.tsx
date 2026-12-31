/** Shape, size and border of a texture, the same for each surface that carries one. */

import { useId } from 'react';
import type { ReactElement } from 'react';
import { Select, SliderInput } from '@/design-system';
import {
  DEFAULT_TEXTURE_SCALE,
  TEXTURE_PATTERNS,
  type TextureConfig,
  type TexturePattern,
} from '@/features/bin-designer/types/texture';
import { useTranslation } from '@/i18n';
import { FeatureToggle } from '../FeatureToggle';
import { textureScale } from './textureScale';

/** What the dropdown shows for each texture: its name, and lines that hint at its relief. */
const TEXTURES: Readonly<Record<TexturePattern, { labelKey: string; icon: string }>> = {
  diamond: {
    labelKey: 'binDesigner.walls.pattern.diamond',
    icon: 'M12 3l9 9-9 9-9-9zM12 3v18M3 12h18',
  },
  ribs: { labelKey: 'binDesigner.texture.ribs', icon: 'M3 13L13 3M5 19L19 5M11 21L21 11' },
};

function TextureIcon({ pattern }: { readonly pattern: TexturePattern }): ReactElement {
  return (
    <svg
      className="h-4 w-4 text-content"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={TEXTURES[pattern].icon} />
    </svg>
  );
}

interface TextureControlsProps {
  readonly texture: TextureConfig;
  readonly onChange: (change: Partial<TextureConfig>) => void;
}

export function TextureControls({ texture, onChange }: TextureControlsProps) {
  const t = useTranslation();
  const id = useId();
  const pick = (value: string): void => {
    const pattern = TEXTURE_PATTERNS.find((name) => name === value);
    if (pattern && pattern !== texture.pattern) onChange({ pattern });
  };
  const setPercent = (percent: number): void => {
    const scale = textureScale(percent);
    if (scale !== null) onChange({ scale });
  };
  return (
    <>
      <div>
        <label htmlFor={id} className="mb-2 block text-xs text-content-secondary">
          {t('binDesigner.texture.pattern')}
        </label>
        <Select
          id={id}
          value={texture.pattern}
          onChange={(event) => pick(event.target.value)}
          options={TEXTURE_PATTERNS.map((name) => ({ id: name, name: t(TEXTURES[name].labelKey) }))}
          leftIcon={<TextureIcon pattern={texture.pattern} />}
          fullWidth
        />
      </div>
      <SliderInput
        label={t('binDesigner.texture.size')}
        value={Math.round((texture.scale ?? DEFAULT_TEXTURE_SCALE) * 100)}
        onChange={setPercent}
        min={0}
        max={100}
        step={5}
        unit="%"
        info={t('binDesigner.texture.sizeHint')}
      />
      <FeatureToggle
        label={t('binDesigner.texture.straightEdges')}
        checked={texture.straightEdges === true}
        onChange={() => onChange({ straightEdges: texture.straightEdges ? undefined : true })}
        info={t('binDesigner.texture.straightEdgesDetail')}
      />
    </>
  );
}
