import { copyText } from './copy-text';

describe('copyText', () => {
  const realClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const useClipboard = (clipboard: unknown) =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });

  afterEach(() => {
    if (realClipboard) Object.defineProperty(navigator, 'clipboard', realClipboard);
    else delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it('answers false only when the clipboard API and execCommand both refuse', async () => {
    useClipboard({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
    const exec = vi.fn().mockReturnValue(false);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec });
    expect(await copyText('https://example.test/?a')).toBe(false);

    exec.mockReturnValue(true);
    expect(await copyText('https://example.test/?a')).toBe(true);
    expect(document.querySelector('textarea')).toBeNull();
  });
});
