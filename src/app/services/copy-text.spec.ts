import { copyText } from './copy-text';

describe('copyText', () => {
  const realClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const realExec = Object.getOwnPropertyDescriptor(document, 'execCommand');
  const useClipboard = (clipboard: unknown) =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });

  afterEach(() => {
    if (realExec) Object.defineProperty(document, 'execCommand', realExec);
    else Reflect.deleteProperty(document, 'execCommand');
    if (realClipboard) Object.defineProperty(navigator, 'clipboard', realClipboard);
    else delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it('answers false only when the clipboard API and execCommand both refuse', async () => {
    useClipboard({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
    const exec = vi.fn().mockReturnValue(false);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec });
    expect(await copyText('https://example.test/?a')).toBe(false);

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    expect(await copyText('https://example.test/?a')).toBe(false);
    exec.mockReturnValue(true);
    expect(await copyText('https://example.test/?a')).toBe(true);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('skips the legacy fallback when the caller is no longer active after a delayed rejection', async () => {
    let rejectWrite!: (reason?: unknown) => void;
    useClipboard({
      writeText: () =>
        new Promise<void>((_resolve, reject) => {
          rejectWrite = reject;
        }),
    });
    const exec = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec });

    let stillOpen = true;
    const pending = copyText('https://example.test/?a', { shouldFallback: () => stillOpen });
    stillOpen = false;
    rejectWrite(new Error('NotAllowedError'));

    expect(await pending).toBe(false);
    expect(exec).not.toHaveBeenCalled();
  });
});
