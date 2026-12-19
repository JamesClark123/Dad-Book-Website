import type { Blocker } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import {
  leavesPageWhileDirty,
  settleBlockedNavigation,
  UNSAVED_CHANGES_PROMPT,
} from '../use-unsaved-changes-guard.js';

describe('the unsaved-changes guard', () => {
  const move = (from: string, to: string) => ({
    currentLocation: { pathname: from },
    nextLocation: { pathname: to },
  });

  it('blocks only a move to another page while dirty', () => {
    expect(leavesPageWhileDirty(true, move('/admin/book', '/admin/photos'))).toBe(true);
    expect(leavesPageWhileDirty(true, move('/admin/book', '/admin/book'))).toBe(false);
    expect(leavesPageWhileDirty(false, move('/admin/book', '/admin/photos'))).toBe(false);
  });

  const blocked = () => ({
    state: 'blocked' as const,
    proceed: vi.fn(),
    reset: vi.fn(),
    location: { pathname: '/admin/photos', search: '', hash: '', state: null, key: 'k' },
  });

  it('asks, then proceeds or stays', () => {
    const leave = blocked();
    const confirm = vi.fn(() => true);
    settleBlockedNavigation(leave as unknown as Blocker, confirm);
    expect(confirm).toHaveBeenCalledWith(UNSAVED_CHANGES_PROMPT);
    expect(leave.proceed).toHaveBeenCalledOnce();
    const stay = blocked();
    settleBlockedNavigation(stay as unknown as Blocker, () => false);
    expect(stay.reset).toHaveBeenCalledOnce();
    expect(stay.proceed).not.toHaveBeenCalled();
  });

  it('does nothing unless a navigation is blocked', () => {
    const confirm = vi.fn(() => true);
    settleBlockedNavigation({ state: 'unblocked' } as unknown as Blocker, confirm);
    expect(confirm).not.toHaveBeenCalled();
  });
});
