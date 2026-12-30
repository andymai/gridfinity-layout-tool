import { useTranslation } from '@/i18n';
import { smallestBedRoomMm } from '@/features/baseplate/utils/bedRoom';
import type { TightPiece } from '@/features/baseplate/utils/bedRoom';

interface BedRoomNoteProps {
  readonly pieces: readonly TightPiece[];
  readonly named?: boolean;
}

export function BedRoomNote({ pieces, named = false }: BedRoomNoteProps) {
  const t = useTranslation();
  if (pieces.length === 0) return null;
  const text = t('baseplate.bedRoomTight', { mm: smallestBedRoomMm(pieces) });
  return (
    <div
      role="status"
      className="mx-4 my-2 rounded bg-warning/10 px-2.5 py-1.5 text-label text-warning"
    >
      {named ? `${pieces.map((p) => p.label).join(', ')}: ${text}` : text}
    </div>
  );
}
