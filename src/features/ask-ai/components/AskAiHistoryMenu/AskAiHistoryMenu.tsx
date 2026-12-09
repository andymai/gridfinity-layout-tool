import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { Button, CheckIcon, IconButton, TrashIcon, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMenuKeyboardNav } from '@/shared/hooks';
import { formatRelativeTime } from '@/shared/hooks/useRelativeTime';
import { HISTORY_LIMITS } from '../../utils/chatHistory';
import type { SavedChat } from '../../utils/chatHistory';
import { COARSE_TARGET } from '../../utils/coarseTarget';

export interface AskAiHistoryMenuProps {
  readonly chats: readonly SavedChat[];
  readonly currentId: string;
  /** The button that opens the menu: a press on it is not a press outside. */
  readonly anchor: RefObject<HTMLElement | null>;
  readonly onOpen: (id: string) => void;
  readonly onDelete: (id: string | null) => Promise<boolean>;
  readonly onClose: () => void;
  readonly touch?: boolean;
}

interface ViewProps {
  readonly label: string;
  readonly onClose: () => void;
  readonly anchor: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}

const ITEM = 'h-auto justify-start rounded-none text-left font-normal';

// Each view mounts as a menu of its own, so the focus goes to its first item when it shows.
function View({ label, onClose, anchor, children }: ViewProps) {
  const menu = useRef<HTMLDivElement>(null);
  const onMenuKeys = useMenuKeyboardNav({
    isOpen: true,
    menuRef: menu,
    onClose: () => {
      anchor.current?.focus();
      onClose();
    },
  });
  return (
    <div
      ref={menu}
      role="menu"
      tabIndex={-1}
      aria-label={label}
      className="py-1 outline-none"
      onKeyDown={(event: KeyboardEvent) => {
        // The menu takes its Escape, so no shortcut of the tool behind the panel runs.
        if (event.key === 'Escape') event.stopPropagation();
        onMenuKeys(event);
      }}
    >
      {children}
    </div>
  );
}

export function AskAiHistoryMenu({
  chats,
  currentId,
  anchor,
  onOpen,
  onDelete,
  onClose,
  touch = false,
}: AskAiHistoryMenuProps) {
  const t = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState<SavedChat | 'all' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onPress = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (root.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('mousedown', onPress);
    return () => document.removeEventListener('mousedown', onPress);
  }, [anchor, onClose]);

  async function confirm(): Promise<void> {
    if (asking === null || deleting) return;
    setDeleting(true);
    setFailed(false);
    const done = await onDelete(asking === 'all' ? null : asking.id);
    setDeleting(false);
    if (done) setAsking(null);
    else setFailed(true);
  }

  return (
    <div
      ref={root}
      className="absolute top-full left-2 z-30 mt-1 w-[calc(100%-1rem)] max-w-[26rem] animate-fade-in rounded-xl border border-stroke bg-surface-elevated shadow-[var(--shadow-floating)]"
      onBlur={(event) => {
        const next = event.relatedTarget;
        // A view that changes drops the focus for a moment, with no next element.
        if (!(next instanceof Node)) return;
        if (!event.currentTarget.contains(next) && !anchor.current?.contains(next)) onClose();
      }}
    >
      {asking === null ? (
        <View key="list" label={t('askAi.history.title')} onClose={onClose} anchor={anchor}>
          <div className="max-h-[min(20rem,45dvh)] overflow-y-auto overscroll-contain">
            {chats.map((chat) => (
              <div key={chat.id} className="group flex items-stretch hover:bg-surface-hover">
                <Button
                  variant="ghost"
                  role="menuitem"
                  aria-current={chat.id === currentId ? 'true' : undefined}
                  className={cn(
                    ITEM,
                    'min-w-0 flex-1 flex-col items-stretch gap-0.5 py-2 pr-1 pl-3 hover:bg-transparent'
                  )}
                  onClick={() => onOpen(chat.id)}
                >
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        'min-w-0 truncate text-sm',
                        chat.id === currentId
                          ? 'font-medium text-content'
                          : 'text-content-secondary'
                      )}
                    >
                      {chat.title}
                    </span>
                    {chat.id === currentId && <CheckIcon size="xs" className="text-accent" />}
                  </span>
                  <span className="text-xs text-content-tertiary">
                    {formatRelativeTime(chat.updatedAt, t)}
                  </span>
                </Button>
                <IconButton
                  size="sm"
                  role="menuitem"
                  touchTarget={touch}
                  aria-label={t('askAi.history.delete', { title: chat.title })}
                  title={t('common.delete')}
                  className={cn(
                    'mr-1.5 h-7 w-7 flex-none self-center text-content-tertiary hover:text-danger',
                    COARSE_TARGET,
                    !touch &&
                      'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100'
                  )}
                  onClick={() => {
                    setFailed(false);
                    setAsking(chat);
                  }}
                >
                  <TrashIcon size="xs" />
                </IconButton>
              </div>
            ))}
          </div>
          <div className="my-1 border-t border-stroke-subtle" />
          <Button
            variant="ghost"
            fullWidth
            role="menuitem"
            className={cn(
              ITEM,
              'px-3 py-2 text-sm text-content-secondary hover:text-danger',
              COARSE_TARGET
            )}
            onClick={() => {
              setFailed(false);
              setAsking('all');
            }}
          >
            {t('askAi.history.clear')}
          </Button>
          <div className="px-3 pt-0.5 pb-1.5 text-xs leading-4 text-content-tertiary">
            {t('askAi.history.note', { count: HISTORY_LIMITS.chats })}
          </div>
        </View>
      ) : (
        <View
          key="confirm"
          label={t(asking === 'all' ? 'askAi.history.confirmClear' : 'askAi.history.confirmDelete')}
          onClose={onClose}
          anchor={anchor}
        >
          <div className="px-3 pt-2 pb-3">
            <div className="text-sm font-semibold text-content">
              {t(asking === 'all' ? 'askAi.history.confirmClear' : 'askAi.history.confirmDelete')}
            </div>
            {asking !== 'all' && (
              <div className="mt-1 truncate text-sm text-content-secondary">{asking.title}</div>
            )}
            <div className="mt-1 text-xs leading-4 text-content-tertiary">
              {t('askAi.history.confirmNote')}
            </div>
            {failed && (
              <div role="alert" className="mt-2 text-xs leading-4 text-danger">
                {t('askAi.history.failed')}
              </div>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <Button
                variant="secondary"
                role="menuitem"
                className={cn('h-8 px-3 text-sm', COARSE_TARGET)}
                onClick={() => setAsking(null)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                role="menuitem"
                loading={deleting}
                className={cn('h-8 px-3 text-sm', COARSE_TARGET)}
                onClick={() => void confirm()}
              >
                {t('common.delete')}
              </Button>
            </div>
          </div>
        </View>
      )}
    </div>
  );
}
