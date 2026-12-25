// @vitest-environment jsdom
// A paper stays closed until somebody asks to look: every request is an
// opening in the audit log, so none may leave without a press.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const link = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), papers: { link } }));

const { PaperPreview } = await import('./PaperPreview');

const LISTED = 'https://server.example/api/papers/open/paper.jpg?t=old';
const FILE = 'https://pictures.example/private/id.jpg?ends=5min';
const show = (/** @type {any} */ props) => render(
  <QueryClientProvider client={new QueryClient()}>
    <PaperPreview of="user:7:front" url={LISTED} label="ID front" {...props} />
  </QueryClientProvider>,
);
const look = () => fireEvent.click(screen.getByRole('button', { name: 'Look at ID front' }));

beforeEach(() => { link.mockReset(); link.mockResolvedValue({ success: true, url: FILE, kind: 'image', expiresAt: '2026-12-25T12:05:00.000Z', outside: false }); });
afterEach(cleanup);

describe('a paper sent for review', () => {
  it('is neither drawn nor asked for in a list', () => {
    const { container } = show();
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('server.example');
    expect(link).not.toHaveBeenCalled();
  });

  it('one press asks for it once and draws what the server answered', async () => {
    show();
    look();
    const picture = await screen.findByAltText('ID front');
    expect(picture.getAttribute('src')).toBe(FILE);
    expect(link).toHaveBeenCalledTimes(1);
    expect(link).toHaveBeenCalledWith('user:7:front');
    fireEvent(window, new Event('focus'));
    expect(link).toHaveBeenCalledTimes(1);
  });

  it('once closed after five minutes, it says so and opens again when asked', async () => {
    show();
    look();
    fireEvent.error(await screen.findByAltText('ID front'));
    expect(screen.getByText(/closes after five minutes\. Open it again/)).toBeTruthy();
    expect(link).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    await waitFor(() => expect(link).toHaveBeenCalledTimes(2));
    expect(await screen.findByAltText('ID front')).toBeTruthy();
  });

  it('a PDF is named and opened in a tab of its own, never drawn', async () => {
    link.mockResolvedValue({ success: true, url: 'https://pictures.example/private/download?x=1', kind: 'pdf', outside: false });
    show({ url: 'https://server.example/api/papers/open/paper.pdf?t=old', label: 'Certificate' });
    fireEvent.click(screen.getByRole('button', { name: 'Look at Certificate' }));
    const tab = await screen.findByRole('link', { name: 'Open Certificate in a new tab' });
    expect(tab.getAttribute('rel')).toBe('noopener noreferrer');
    expect(document.querySelector('img, iframe')).toBeNull();
  });

  it('a refusal is said, and not asked again by itself', async () => {
    link.mockRejectedValue(Object.assign(new Error('Paper not found.'), { statusCode: 404, code: 'PAPER_NOT_FOUND' }));
    show();
    look();
    expect(await screen.findByText('It is not there, or you may not open it.')).toBeTruthy();
    expect(link).toHaveBeenCalledTimes(1);
  });

  it('an address that is not a web address is never drawn or linked', async () => {
    link.mockResolvedValue({ success: true, url: 'javascript:alert(1)', kind: 'pdf' });
    show();
    look();
    expect(await screen.findByText('Its address is not a web address.')).toBeTruthy();
    expect(document.querySelector('a, img')).toBeNull();
  });

  it('nothing sent, and somebody without the right, have nothing to press', () => {
    show({ url: null });
    expect(screen.getByText('Not sent')).toBeTruthy();
    cleanup();
    show({ locked: 'Only somebody who decides on papers can open it.' });
    expect(screen.getByText(/Sent\. Only somebody who decides/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
