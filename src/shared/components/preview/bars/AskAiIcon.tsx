import { ASK_AI_ICON_PATHS } from '@/shared/constants/iconPaths';

export function AskAiIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3" fill="currentColor" aria-hidden="true">
      {ASK_AI_ICON_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
