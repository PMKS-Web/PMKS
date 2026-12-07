import { hasSafariBars } from './safari-bars';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';

describe('hasSafariBars', () => {
  it('is true of a Safari tab on an iPhone or an iPad', () => {
    expect(hasSafariBars(`${IPHONE} Version/26.1 Mobile/15E148 Safari/604.1`)).toBe(true);
    expect(
      hasSafariBars(
        'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1'
      )
    ).toBe(true);
  });

  it('is false of the other browsers on an iPhone, each of which names itself', () => {
    for (const token of [
      'CriOS/141.0.7390.41',
      'FxiOS/144.0',
      'EdgiOS/141.0.3537.71',
      'GSA/390.0',
    ]) {
      expect(hasSafariBars(`${IPHONE} ${token} Mobile/15E148 Safari/604.1`), token).toBe(false);
    }
  });

  it("is false of an app's built-in browser, which leaves out Safari/", () => {
    expect(hasSafariBars(`${IPHONE} Mobile/15E148 Instagram 390.0.0.0`)).toBe(false);
  });

  it('is false off iOS: Chrome on Android and Safari on a Mac', () => {
    expect(
      hasSafariBars(
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36'
      )
    ).toBe(false);
    expect(
      hasSafariBars(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15'
      )
    ).toBe(false);
  });
});
