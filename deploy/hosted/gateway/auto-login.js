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

  const started = Date.now();
  const timer = setInterval(() => {
    if (Date.now() - started > 15_000) return clearInterval(timer);
    const select = find(document, 'select')[0];
    if (!select || !openedByGame) return;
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
