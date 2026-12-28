// @vitest-environment jsdom
import { renderHook, act, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthContext';
import { queryClientInstance as cache } from './query-client';
import { typeDraft, draftOf } from './supportDrafts';
import { auth } from './api';

it('removes all cached desks and drafts before logout finishes', async () => {
  const token = 'h.' + btoa(JSON.stringify({ scope: 'support', id: 1 })) + '.s';
  vi.spyOn(auth, 'restore').mockResolvedValue({ accessToken: token });
  let release;
  vi.spyOn(auth, 'logout').mockReturnValue(new Promise(resolve => { release = resolve; }));
  const { result, unmount } = renderHook(useAuth, { wrapper: AuthProvider });
  try {
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    cache.setQueryData(['admin', 'disputes'], ['private']);
    cache.setQueryData(['support', 'list'], ['private']);
    typeDraft('reply', 'private');
    let pending;
    act(() => { pending = result.current.logout(); });
    expect(result.current.isAuthenticated).toBe(false);
    expect(cache.getQueryCache().getAll()).toHaveLength(0);
    expect(draftOf('reply')).toBeUndefined();
    release();
    await pending;
  } finally {
    unmount();
    cache.clear();
    vi.restoreAllMocks();
  }
});
