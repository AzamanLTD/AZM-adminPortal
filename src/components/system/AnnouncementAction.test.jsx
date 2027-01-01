// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AuthContext } from '@/lib/AuthContext';
import { toast } from 'sonner';
import { AnnouncementAction } from './AnnouncementAction';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const campaignId = '7f4b2f29-ac13-41fc-9582-744299656801';
const phone = {
  success: true, audience: 'MISSING_PHONE', count: 9, campaignId,
  title: 'Verify your phone number', body: 'Add and verify your phone number in Settings.',
};
const draft = { audience: 'ALL', title: 'New in Eat', body: 'Welcome ❤️\nTry our new menu.' };
const response = (data, status = 200) => new Response(JSON.stringify(data), { status });
const button = (name) => screen.getByRole('button', { name });
const press = (name) => fireEvent.click(button(name));
const post = vi.fn();
function page(permissions = ['platform.settings'], id = 1) {
  vi.stubGlobal('fetch', post);
  const user = { id, rights: 'known', permissions };
  return <AuthContext.Provider value={{ user }}><AnnouncementAction /></AuthContext.Provider>;
}
function open() {
  render(page());
  press('New announcement');
}
function compose() {
  open();
  fireEvent.click(screen.getByRole('tab', { name: 'Everyone' }));
  expect(button('Preview audience').disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: draft.title } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: draft.body } });
}
function sent(i) {
  const [url, init] = post.mock.calls[i];
  return [new URL(url, location.href).pathname, init.method, JSON.parse(init.body)];
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  post.mockReset();
});

describe('Announcements from Notifications', () => {
  it('requires platform rights and never carries a draft between operators', () => {
    const view = render(page(['users.view']));
    expect(screen.queryByRole('button')).toBeNull();
    view.rerender(page());
    press('New announcement');
    view.rerender(page(['*'], 2));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('previews the fixed reminder, sends only on confirmation and blocks empty audiences', async () => {
    post.mockResolvedValueOnce(response({ ...phone, count: 0 })).mockResolvedValueOnce(response(phone)).mockResolvedValueOnce(response(phone));
    compose();
    fireEvent.click(screen.getByRole('tab', { name: 'Phone reminder' }));
    press('Preview audience');
    await screen.findByText('No eligible accounts.');
    expect(button('Publish notice').disabled).toBe(true);
    press('Edit audience or message');
    press('Preview audience');
    await screen.findByText('9 accounts currently eligible');
    expect(sent(1)).toEqual(['/api/admin/announcements/preview', 'POST', { audience: 'MISSING_PHONE' }]);
    expect(toast.success).not.toHaveBeenCalled();
    const publish = button('Publish notice');
    fireEvent.click(publish);
    fireEvent.click(publish);
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Published to 9 accounts.'));
    expect(sent(2)).toEqual(['/api/admin/announcements', 'POST', { audience: 'MISSING_PHONE', campaignId }]);
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('preserves emoji and message lines and retries a lost response with the reviewed identity', async () => {
    const all = { ...phone, ...draft };
    post.mockResolvedValueOnce(response(all)).mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(response({ ...all, count: 0, alreadyPublished: true, originalCount: 9 }));
    compose();
    press('Preview audience');
    await screen.findByText('9 accounts currently eligible');
    expect(sent(0)[2]).toEqual(draft);
    expect(screen.getByText(/Welcome/).textContent).toEqual(draft.body);
    press('Publish notice');
    await screen.findByText(/Publication could not be confirmed/);
    expect(toast.success).not.toHaveBeenCalled();
    press('Publish notice');
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Already published to 9 accounts.'));
    expect(sent(2)).toEqual(sent(1));
    expect(sent(1)[2]).toEqual({ ...draft, campaignId });
  });

  it('returns to the draft on an expired or changed audience', async () => {
    post.mockResolvedValueOnce(response({ ...phone, ...draft })).mockResolvedValueOnce(response({ code: 'REVIEW_REQUIRED' }, 409));
    compose();
    press('Preview audience');
    await screen.findByText('9 accounts currently eligible');
    press('Publish notice');
    await screen.findByText(/review expired/);
    expect(screen.getByLabelText('Message').value).toBe(draft.body);
    expect(screen.queryByText('Publish notice')).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('requires a confirmed identity before it accepts a publish attempt', async () => {
    post.mockResolvedValueOnce(response(phone))
      .mockResolvedValueOnce(response({ code: 'ADMIN_PROOF_REQUIRED', ways: ['password'] }, 403))
      .mockResolvedValueOnce(response(phone));
    open();
    press('Preview audience');
    await screen.findByText('9 accounts currently eligible');
    press('Publish notice');
    await screen.findByText(/Confirm your identity/);
    expect(toast.success).not.toHaveBeenCalled();
    press('Publish notice');
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Published to 9 accounts.'));
    expect(sent(2)).toEqual(sent(1));
  });

  it('closes a denied composer and does not offer the action again', async () => {
    post.mockResolvedValueOnce(response({ requiredPermissions: ['platform.settings'] }, 403));
    open();
    press('Preview audience');
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(screen.queryByText('New announcement')).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('will not claim success for a receipt from a different campaign', async () => {
    post.mockResolvedValueOnce(response(phone))
      .mockResolvedValueOnce(response({ ...phone, campaignId: 'b1a8368b-6743-4863-9460-86f2a450ee86' }));
    open();
    press('Preview audience');
    await screen.findByText('9 accounts currently eligible');
    press('Publish notice');
    await screen.findByText(/Publication could not be confirmed/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it.each([{ count: null }, { count: -1 }, { campaignId: '' }, { audience: 'ALL' }])('rejects an unusable preview %j', async (change) => {
    post.mockResolvedValueOnce(response({ ...phone, ...change }));
    open();
    press('Preview audience');
    await screen.findByText(/could not be checked/);
    expect(screen.queryByText('Publish notice')).toBeNull();
  });
});
