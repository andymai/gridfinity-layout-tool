import { cn } from '@/design-system';

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export function AskAiGlyph({
  paths,
  className,
}: {
  readonly paths: readonly string[];
  readonly className?: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn('h-3 w-3', className)}
      {...STROKE}
      strokeWidth={2}
      aria-hidden="true"
    >
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

// One glyph and tone for each kind of change, so a row reads before its words do.
