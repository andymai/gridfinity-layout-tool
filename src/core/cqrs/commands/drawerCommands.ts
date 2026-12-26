/**
 * Drawer & Layout Metadata Commands
 */

import type { BaseCommand } from '../types';
import type { ChangeSet } from '../changeSet/schema';
import type { BinShift, GridShiftChange } from '@/core/cqrs/events/drawerEvents';
import type {
  BaseplateDesignId,
  Drawer,
  DrawerOutline,
  MeasuredDrawerMm,
  StoredBaseplateParams,
} from '@/core/types';

/**
 * Drawer updates. `measuredMm: null` clears the stored measurement (the
 * model field itself is `MeasuredDrawerMm | undefined`; null only exists
 * on the command wire, like drawer.setOutline).
 */
export type UpdateDrawerPayload = Partial<Omit<Drawer, 'measuredMm'>> & {
  readonly measuredMm?: MeasuredDrawerMm | null;
  /**
   * Moves every placed bin by this many grid units with the resize, so the
   * bins stay on their cells when cells go at the left or the front.
   */
  readonly shiftBins?: BinShift;
};

export type UpdateDrawerCommand = BaseCommand<'drawer.update', UpdateDrawerPayload>;

/** Set or clear (null) the drawer's non-rectangular boundary. */
export type SetDrawerOutlineCommand = BaseCommand<
  'drawer.setOutline',
  { readonly outline: DrawerOutline | null }
>;

export type SetNameCommand = BaseCommand<'layout.setName', { readonly name: string }>;

export type SetPrintBedSizeCommand = BaseCommand<
  'layout.setPrintBedSize',
  { readonly size: number; readonly depth?: number }
>;

export type SetGridUnitMmCommand = BaseCommand<'layout.setGridUnitMm', { readonly mm: number }>;

/** `mm: null` clears the non-square Y pitch back to a square grid. */
export type SetGridUnitMmYCommand = BaseCommand<
  'layout.setGridUnitMmY',
  { readonly mm: number | null }
>;

export type SetMagnetAnchorCommand = BaseCommand<
  'layout.setMagnetAnchor',
  { readonly anchor: 'edge' | 'center' }
>;

export type SetLowProfileBaseCommand = BaseCommand<
  'layout.setLowProfileBase',
  { readonly enabled: boolean }
>;

export type SetHeightUnitMmCommand = BaseCommand<'layout.setHeightUnitMm', { readonly mm: number }>;

export type SetBaseplateParamsCommand = BaseCommand<
  'layout.setBaseplateParams',
  { readonly params: StoredBaseplateParams; readonly gridShift?: GridShiftChange }
>;

export type ApplyChangeSetCommand = BaseCommand<
  'layout.applyChangeSet',
  { readonly changeSet: ChangeSet }
>;

export type SetActiveBaseplateCommand = BaseCommand<
  'layout.setActiveBaseplate',
  { readonly designId: BaseplateDesignId | null; readonly params: StoredBaseplateParams }
>;

export type DrawerCommand =
  | UpdateDrawerCommand
  | SetDrawerOutlineCommand
  | SetNameCommand
  | SetPrintBedSizeCommand
  | SetGridUnitMmCommand
  | SetGridUnitMmYCommand
  | SetMagnetAnchorCommand
  | SetLowProfileBaseCommand
  | SetHeightUnitMmCommand
  | SetBaseplateParamsCommand
  | SetActiveBaseplateCommand
  | ApplyChangeSetCommand;
