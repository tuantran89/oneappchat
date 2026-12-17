import type { AppConfig, TileLayoutPreset, Workspace } from '@onechat/shared';

/** Pane slot inside a tiled workspace. */
export type PaneSlot = 'primary' | 'secondary' | 'tertiary';

const THREE_PANE_LAYOUTS: TileLayoutPreset[] = [
  '3-col',
  'main-left-2',
  'main-right-2',
  '2-top-1-bottom',
];

function effectiveLayout(ws: Workspace): TileLayoutPreset {
  return ws.tileLayout ?? (ws.splitServiceId ? '2-col' : 'single');
}

/**
 * Returns the service ids currently shown in each pane of a workspace, in pane order.
 *
 * @param ws - Workspace to inspect.
 * @returns Visible pane service ids (primary first), without nulls.
 */
export function getVisiblePaneIds(ws: Workspace | null | undefined): string[] {
  if (!ws) {
    return [];
  }
  const layout = effectiveLayout(ws);
  const ids: Array<string | null | undefined> = [ws.activeServiceId];
  if (layout !== 'single') {
    ids.push(ws.splitServiceId);
  }
  if (THREE_PANE_LAYOUTS.includes(layout)) {
    ids.push(ws.tertiaryServiceId);
  }
  return ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/**
 * Resolves which service toolbar actions (find, zoom, mute, sleep, reload…) should target:
 * the pane the user last clicked when it is still visible, otherwise the primary pane.
 *
 * @param config - Current app config.
 * @param focusedServiceId - Service id of the last focused pane, if any.
 * @returns Target service id, or null when the workspace is empty.
 */
export function resolveTargetServiceId(
  config: AppConfig,
  focusedServiceId: string | null,
): string | null {
  const ws = config.workspaces.find((item) => item.id === config.activeWorkspaceId);
  const visible = getVisiblePaneIds(ws);
  if (focusedServiceId && visible.includes(focusedServiceId)) {
    return focusedServiceId;
  }
  return ws?.activeServiceId ?? null;
}

/**
 * Places a service into a specific pane, swapping with whatever was there and growing the tile
 * layout when a pane that is not yet shown is targeted (used by sidebar drag-and-drop).
 *
 * @param ws - Workspace to update.
 * @param serviceId - Service to place.
 * @param pane - Target pane slot.
 * @returns Updated workspace (same object when nothing changes).
 */
export function assignServiceToPane(ws: Workspace, serviceId: string, pane: PaneSlot): Workspace {
  const slots: Record<PaneSlot, string | null> = {
    primary: ws.activeServiceId,
    secondary: ws.splitServiceId,
    tertiary: ws.tertiaryServiceId ?? null,
  };
  if (slots[pane] === serviceId) {
    return ws;
  }
  const currentSlot = (Object.keys(slots) as PaneSlot[]).find((slot) => slots[slot] === serviceId);
  const displaced = slots[pane];
  slots[pane] = serviceId;
  if (currentSlot) {
    slots[currentSlot] = displaced;
  }

  let layout = effectiveLayout(ws);
  if (pane === 'secondary' && layout === 'single') {
    layout = '2-col';
  }
  if (pane === 'tertiary' && !THREE_PANE_LAYOUTS.includes(layout)) {
    layout = '3-col';
  }
  if (!slots.primary) {
    slots.primary = slots.secondary ?? slots.tertiary;
  }

  return {
    ...ws,
    activeServiceId: slots.primary,
    splitServiceId: slots.secondary,
    tertiaryServiceId: slots.tertiary,
    tileLayout: layout,
  };
}

/** Snap targets (fractions) used while dragging a split divider. */
export const SPLIT_SNAP_POINTS = [1 / 3, 1 / 2, 2 / 3];

/**
 * Snaps a split ratio to 1/3, 1/2 or 2/3 when within `threshold`, then clamps to [0.2, 0.8].
 *
 * @param ratio - Raw ratio from the pointer position.
 * @param threshold - Snap distance (fraction of the viewport).
 * @returns Snapped and clamped ratio.
 */
export function snapSplitRatio(ratio: number, threshold = 0.02): number {
  const clamped = Math.min(0.8, Math.max(0.2, Number.isFinite(ratio) ? ratio : 0.5));
  const snap = SPLIT_SNAP_POINTS.find((point) => Math.abs(point - clamped) <= threshold);
  return snap ?? clamped;
}
