// Added to the Wallet Gateway's login page by entrypoint.mjs.
//
// Damlnaut has one network and guest sign-in, so there is nothing to choose:
// pick the network and press Connect for the player. This runs only when the
// game opened the window: the opener must prove its origin with a message,
// which the wallet SDK sends anyway. For any other site, or if anything looks
// different from expected, it does nothing and the normal login form stays.
(() => {
  const gameOrigins = window.DAMLNAUT_GAME_ORIGINS ?? [];
  if (!window.opener || gameOrigins.length === 0) return;
  let openedByGame = false;
  window.addEventListener('message', (event) => {
    if (event.source === window.opener && gameOrigins.includes(event.origin)) openedByGame = true;
  });
  // Do not loop if sign-in fails and the gateway returns to this page.
  const KEY = 'damlnaut-auto-login';
  if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 20_000) return;

  const find = (root, selector, out = []) => {
    out.push(...root.querySelectorAll(selector));
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) find(el.shadowRoot, selector, out);
    return out;
  };

  // A returning player may still have a sign-in stored here. The gateway
  // checks it when this page opens and, if its session is gone, clears what it
  // stored for the game, including the network picked below. Connecting before
  // that check ends loses the network, and the login then fails every time.
  // So wait until the stored sign-in is gone (when it is still good, the
  // gateway leaves this page by itself).
  const checkingStoredSignIn = () =>
    Object.keys(localStorage).some((key) => key.endsWith('.accessToken') && gameOrigins.some((origin) => key.includes(origin)));

  const started = Date.now();
  const timer = setInterval(() => {
    if (Date.now() - started > 30_000) return clearInterval(timer);
    const select = find(document, 'select')[0];
    if (!select || !openedByGame || checkingStoredSignIn()) return;
    const networks = [...select.options].filter((o) => !o.disabled && o.index > 0);
    if (networks.length === 0) return;
    clearInterval(timer);
    if (networks.length > 1) return;
    sessionStorage.setItem(KEY, String(Date.now()));
    select.selectedIndex = networks[0].index;
    select.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
    setTimeout(() => {
      find(document, 'button')
        .find((b) => b.textContent.trim() === 'Connect' && !b.disabled)
        ?.click();
    }, 50);
  }, 100);
})();
