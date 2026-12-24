import { Kbd, Switch } from '@/design-system';

export function SwitchRow({
  label,
  shortcut,
  checked,
  onChange,
}: {
  readonly label: string;
  readonly shortcut?: string;
  readonly checked: boolean;
  readonly onChange: () => void;
}) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-xs font-medium text-content-secondary">
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </span>
      <Switch size="sm" checked={checked} onChange={onChange} aria-label={label} />
    </div>
  );
}
