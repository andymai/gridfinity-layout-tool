/**
 * Command Palette component using cmdk.
 * Provides quick access to actions and keyboard shortcuts.
 *
 * The render body composes commands from `COMMAND_DEFINITIONS` with their
 * action handlers and contextual boost scores; both are computed in sibling
 * hooks to keep this file focused on presentation.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Command } from 'cmdk';
import { Kbd } from '@/design-system';
import { useTranslation } from '@/i18n';
import { SubHeader } from '@/shared/components/PanelText';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import {
  COMMAND_DEFINITIONS,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  DESIGNER_COMMAND_IDS,
} from '../../commands';
import { useRecentCommandsStore } from '../../store/recentStore';
import { CommandPaletteFooter } from '../CommandPaletteFooter';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { ASK_AI_ICON_PATHS, ICON_PATHS } from '@/shared/constants/iconPaths';
import { commandPaletteFilter, PRE_RANKED_VALUE_PREFIX } from '@/shared/utils/commandPaletteFilter';
import { useActionHandlers, type ActionHandler } from './commandPaletteActionHandlers';
import { useContextBoosts } from './commandPaletteContextBoosts';
import { CategoryIcon, CommandItem } from './commandPaletteParts';
import { commandItemValue } from './commandItemValue';

const ASK_AI_QUERY_VALUE = `${PRE_RANKED_VALUE_PREFIX}ask-ai-query`;

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Optional initial query to seed the search input when the palette opens.
   * Used by the Help modal's empty-state fall-through so users land here with
   * their query already typed.
   */
  initialQuery?: string;
  /** Results another feature contributes for the typed query, shown above the commands. */
  extraResults?: (query: string, close: () => void) => ReactNode;
}

export function CommandPalette({
  open,
  onOpenChange,
  initialQuery = '',
  extraResults,
}: CommandPaletteProps) {
  const t = useTranslation();
  // App.tsx unmounts this component when closed (`{commandPaletteOpen && <CommandPalette/>}`),
  // so the initial state runs fresh on every open — no need to re-seed via effect.
  const [searchValue, setSearchValue] = useState(initialQuery);

  // Frecency tracking
  const recordUsage = useRecentCommandsStore((s) => s.recordUsage);

  // Build all action handlers via extracted hook
  const actionHandlers = useActionHandlers();

  const getAction = useCallback(
    (id: string): ActionHandler => actionHandlers[id] ?? null,
    [actionHandlers]
  );

  // Contextual boost multipliers based on current app state
  const contextBoosts = useContextBoosts();

  const { isDesignerRoute } = useDesignerRouting();

  // Build commands with availability and boosted scores
  const commands = useMemo(() => {
    const { getFrecencyScore } = useRecentCommandsStore.getState();

    return COMMAND_DEFINITIONS.filter((def) => !isDesignerRoute || DESIGNER_COMMAND_IDS.has(def.id))
      .map((def) => {
        const frecency = getFrecencyScore(def.id);
        const boost = contextBoosts[def.id] ?? 1.0;
        const action = getAction(def.id);
        return {
          ...def,
          action,
          isAvailable: action !== null,
          effectiveScore: frecency * boost,
        };
      })
      .filter((command) => command.isAvailable || !command.hideWhenUnavailable);
  }, [getAction, contextBoosts, isDesignerRoute]);

  // Group commands by category
  const groupedCommands = useMemo(() => {
    const groups: Partial<Record<string, typeof commands>> = {};
    for (const cmd of commands) {
      const cat = cmd.category;
      (groups[cat] ??= []).push(cmd);
    }
    return groups;
  }, [commands]);

  // Frecent commands (combines frequency + recency + context)
  const recentCommands = useMemo(() => {
    return commands
      .filter((c) => c.isAvailable && c.effectiveScore > 0.01)
      .sort((a, b) => b.effectiveScore - a.effectiveScore)
      .slice(0, 5);
  }, [commands]);

  // IDs of commands shown in recent section (to avoid duplicates)
  const recentCommandIds = useMemo(
    () => new Set(recentCommands.map((c) => c.id)),
    [recentCommands]
  );

  // cmdk 1.1 calls onValueChange only when `value` is controlled.
  const [highlightedValue, setHighlightedValue] = useState('');
  const selectedCommand = useMemo(() => {
    const commandId = highlightedValue.split('::')[0];
    return commands.find((c) => c.id === commandId) ?? null;
  }, [commands, highlightedValue]);

  const matchCount = useMemo(
    () =>
      searchValue
        ? commands.filter((cmd) => commandPaletteFilter(commandItemValue(cmd, t), searchValue) > 0)
            .length
        : commands.length,
    [commands, searchValue, t]
  );

  // Text that matches no command can still be a question.
  const ask = useAskAiEntry((s) => s.ask);
  const question = searchValue.trim();
  const askAbout = ask !== null && question !== '' && matchCount === 0 ? ask : null;

  // Handle command selection
  const handleSelect = useCallback(
    (id: string) => {
      const cmd = commands.find((c) => c.id === id);
      if (cmd?.action) {
        recordUsage(id);
        onOpenChange(false);
        // Execute after closing to avoid focus issues
        requestAnimationFrame(() => {
          cmd.action?.();
        });
      }
    },
    [commands, recordUsage, onOpenChange]
  );

  // Close on escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100]" role="presentation" onClick={() => onOpenChange(false)}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px] animate-fade-in" />

      {/* Palette container - top aligned like Spotlight */}
      <div className="absolute top-[15%] left-1/2 -translate-x-1/2 w-full max-w-[560px] px-4">
        <Command
          className="rounded-xl border border-stroke bg-surface-secondary shadow-xl animate-scale-in overflow-hidden"
          onClick={(e) => e.stopPropagation()}
          filter={commandPaletteFilter}
          loop
          value={highlightedValue}
          onValueChange={setHighlightedValue}
        >
          {/* Search input with icon */}
          <div className="flex items-center gap-3 px-4 border-b border-stroke-subtle bg-surface-secondary">
            <svg
              className="w-4 h-4 text-content-tertiary shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2.5}
            >
              {ICON_PATHS.search.map((d) => (
                <path key={d} strokeLinecap="round" strokeLinejoin="round" d={d} />
              ))}
            </svg>
            <Command.Input
              value={searchValue}
              onValueChange={setSearchValue}
              placeholder={t('commandPalette.placeholder')}
              className="flex-1 py-3.5 text-lg bg-transparent text-content placeholder:text-content-tertiary outline-none"
              // oxlint-disable-next-line jsx-a11y/no-autofocus -- Intentional autofocus for modal/dialog UX
              autoFocus
            />
            <Kbd variant="keycap" className="hidden sm:inline-flex">
              Esc
            </Kbd>
          </div>

          <Command.List className="max-h-[50vh] overflow-y-auto overflow-x-hidden py-2 scrollbar-thin">
            <Command.Empty className="py-10 text-center">
              <div className="flex flex-col items-center gap-2 text-content-tertiary">
                <div className="w-10 h-10 rounded-lg bg-surface-hover flex items-center justify-center">
                  <svg
                    className="w-5 h-5 opacity-60"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={1.5}
                  >
                    {ICON_PATHS.questionCircle.map((d) => (
                      <path key={d} strokeLinecap="round" strokeLinejoin="round" d={d} />
                    ))}
                  </svg>
                </div>
                <p className="text-sm text-content-secondary">{t('commandPalette.noResults')}</p>
              </div>
            </Command.Empty>

            {extraResults?.(searchValue, () => onOpenChange(false))}

            {/* cmdk counts it as a result, so "No commands found" stays away. */}
            {askAbout && (
              <Command.Group className="mb-0.5">
                <Command.Item
                  value={ASK_AI_QUERY_VALUE}
                  onSelect={() => {
                    onOpenChange(false);
                    requestAnimationFrame(() => askAbout({ way: 'palette', text: question }));
                  }}
                  className="flex items-center gap-2 mx-2 px-2.5 py-2 rounded-lg cursor-pointer text-body text-content transition-colors data-[selected=true]:bg-accent/10 data-[selected=true]:text-accent focus-visible:outline-none"
                >
                  <svg
                    viewBox="0 0 16 16"
                    className="h-3.5 w-3.5 flex-none"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    {ASK_AI_ICON_PATHS.map((d) => (
                      <path key={d} d={d} />
                    ))}
                  </svg>
                  <span className="truncate">
                    {t('commandPalette.askAiQuery', { query: question })}
                  </span>
                </Command.Item>
              </Command.Group>
            )}

            {recentCommands.length > 0 && (
              <Command.Group
                heading={
                  <div className="flex items-center gap-1.5 px-3 pb-1.5 pt-1">
                    <svg
                      className="w-3 h-3 text-content-tertiary"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      {ICON_PATHS.clock.map((d) => (
                        <path key={d} strokeLinecap="round" strokeLinejoin="round" d={d} />
                      ))}
                    </svg>
                    <SubHeader>{t('commandPalette.recent')}</SubHeader>
                  </div>
                }
                className="mb-0.5"
              >
                {recentCommands.map((cmd) => (
                  <CommandItem
                    key={`recent-${cmd.id}`}
                    command={cmd}
                    onSelect={handleSelect}
                    t={t}
                  />
                ))}
              </Command.Group>
            )}

            {/* Grouped commands (excluding ones already in Recent) */}
            {CATEGORY_ORDER.map((category) => {
              const categoryCommands = (groupedCommands[category] ?? []).filter(
                (cmd) => !recentCommandIds.has(cmd.id)
              );
              if (!categoryCommands.length) return null;

              return (
                <Command.Group
                  key={category}
                  heading={
                    <div className="flex items-center gap-1.5 px-3 pb-1.5 pt-2.5 first:pt-1">
                      <CategoryIcon category={category} />
                      <SubHeader>{t(CATEGORY_LABELS[category])}</SubHeader>
                    </div>
                  }
                  className="mb-0.5"
                >
                  {categoryCommands.map((cmd) => (
                    <CommandItem key={cmd.id} command={cmd} onSelect={handleSelect} t={t} />
                  ))}
                </Command.Group>
              );
            })}
          </Command.List>

          {/* Footer with keyboard hints */}
          <CommandPaletteFooter selectedCommand={selectedCommand} matchCount={matchCount} />
        </Command>
      </div>
    </div>
  );
}
