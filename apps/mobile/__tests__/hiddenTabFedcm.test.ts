import { refuseFedcmButtonWhenHidden } from '@/lib/auth/hiddenTabFedcm';

describe('the FedCM dialog of a sign-in button, asked from a hidden tab', () => {
  const tab = { visibilityState: 'visible' };
  const before = { document: globalThis.document, DOMException: globalThis.DOMException };
  beforeAll(() => {
    Object.assign(globalThis, { document: tab, DOMException: before.DOMException ?? class extends Error { constructor(m: string, public name: string) { super(m); } } });
  });
  afterAll(() => void Object.assign(globalThis, before));

  const setup = () => {
    const asked: unknown[] = [];
    const credentials = {
      get(this: unknown, o: unknown) {
        // Chrome refuses a call that has lost its object.
        if (this !== credentials) throw new TypeError('Illegal invocation');
        asked.push(o);
        return Promise.resolve(null);
      },
    } as unknown as CredentialsContainer;
    refuseFedcmButtonWhenHidden(credentials);
    return { credentials, asked };
  };
  const button = { identity: { mode: 'active', providers: [] } } as CredentialRequestOptions;
  const oneTap = { identity: { mode: 'passive', providers: [] } } as CredentialRequestOptions;

  it('never reaches Chrome, and reaches it once the tab is in front', async () => {
    const { credentials, asked } = setup();
    tab.visibilityState = 'hidden';
    await expect(credentials.get(button)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(asked).toEqual([]);
    tab.visibilityState = 'visible';
    await credentials.get(button);
    expect(asked).toEqual([button]);
  });

  it('leaves every other request as it was, and wraps only once', async () => {
    const { credentials, asked } = setup();
    const wrapped = credentials.get;
    refuseFedcmButtonWhenHidden(credentials);
    expect(credentials.get).toBe(wrapped);
    tab.visibilityState = 'hidden';
    await credentials.get(oneTap);
    await credentials.get();
    expect(asked).toEqual([oneTap, undefined]);
  });

  it('does nothing where the browser has no credentials', () => {
    expect(() => refuseFedcmButtonWhenHidden(undefined)).not.toThrow();
  });
});
