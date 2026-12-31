# «Termínalo en tu dispositivo»: the agent prepares the form, the person sends it from their phone

**Priority:** high. Ashby is Empleo's most common portal and nothing sent from the runner gets through it.
**Gate:** Jaime's OK for one real application sent this way (Next).
**Next:** build slice 1 on beta, then Jaime sends one real Ashby application of his choice from his phone. Only that says whether Ashby takes it.

## Why

- Ashby rejected applications as possible spam after the person had solved the CAPTCHA in the live view (Causa Prima, 2026-12-27); Recruitee answered 422. A better live view does not change it: the page still runs in a headless browser on Google Cloud.
- The same two Causa Prima applications, sent by Jaime from his own Chrome, were accepted (Ashby's mail, 2026-12-28 08:59). It is not isolated whether the network, the browser or both were the cause. His own device changes both.
- This is not a disguise: it is the person's own browser and network, and the person reviews and sends.

## Options compared

| | Fills the form | Attaches the CV | Where | Against |
|---|---|---|---|---|
| A link plus answers to copy | No, one paste per question | By hand, from Archivos | Any device | What «Para terminar tú» does today: the list grows |
| **The app's WebView (recommended)** | Yes | Yes | iPhone and Android | Google often refuses its sign-in inside a WebView |
| A desktop browser extension | Yes | Yes | The Mac only | A second product to publish and update; not on the phone |

The WebView is already in the app's binary (`react-native-webview`, used by `InstagramPlayer.tsx`), so slice 1 can ship over the air.

## What was tried (2026-12-31)

Two public Ashby forms (Langdock, Moss) in a `WKWebView`, the iPhone's engine, on a Mac, with all network cut before touching the form. Nothing was sent.

- Name and email set by script stay in the form's own state.
- The CV's field (`#_systemfield_resume`) takes a file built in the page: Ashby shows its name and starts its upload (cut).
- The form and reCAPTCHA's frames load.

**Not known:** whether Ashby accepts the send from a WebView, how often its CAPTCHA shows there, the other kinds of question (location search, yes/no buttons, dates), and Android.

## Slices

1. **Ashby, one form:** the agent leaves the link, the answers by question and the CV; a card in its chat, «Revisar y enviar», opens the form in the app, filled. The person reviews it, solves the CAPTCHA if there is one, and taps the page's own send button. The app never taps it.
2. **The agent knows it went:** the page's thank-you is told to the agent, and the mail's receipt confirms it.
3. **Other portals without an account** (Recruitee, BambooHR), one by one, each tried first. A portal that only has «Entrar con Google» stays out.

## Limits

- No faked fingerprint or user agent, no solving of CAPTCHAs, no send without the person's tap.
- The script that fills runs only on the portal's own site, and reads nothing back but whether it was sent.
