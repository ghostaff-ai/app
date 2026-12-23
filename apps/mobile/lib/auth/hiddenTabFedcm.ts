// Chrome (155 to 158 tried on Linux; the same code is in 159 and in Chromium's main, 2026-12-23) closes whole, every
// window, when a page asks for the FedCM dialog of a sign-in button from a tab that is not in front: it looks for the
// window behind the tab and finds none (FedCmAccountSelectionView::CreateDialogWidget). Google's button asks some 10 ms
// after the click, so a person has to change tabs in that instant, or the page be slow; something driving the browser in
// a background tab does it every time. Nobody is looking at that dialog, so it is refused here instead. A switch in the
// same few milliseconds as the request can still get past. Remove it once Chrome checks for the window itself.

type Get = CredentialsContainer['get'];
const guarded = new WeakSet<CredentialsContainer>();

/** From a hidden tab, the page's credential requests for a button's dialog fail at once; every other one goes on as it was. */
export function refuseFedcmButtonWhenHidden(credentials: CredentialsContainer | undefined = globalThis.navigator?.credentials): void {
  if (!credentials || guarded.has(credentials)) return;
  guarded.add(credentials);
  const get: Get = credentials.get.bind(credentials);
  credentials.get = (options) => {
    const mode = (options as { identity?: { mode?: string } } | undefined)?.identity?.mode;
    if (mode === 'active' && document.visibilityState === 'hidden') {
      return Promise.reject(new DOMException('The tab is not in front', 'NotAllowedError'));
    }
    return get(options);
  };
}
