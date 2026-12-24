import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * Hosted builds get a content security policy: the page may load code only
 * from itself and talk only to the game API and the wallet gateway. It is
 * written into the page because static hosts differ in how headers are set.
 * A build without both addresses (local development, or a player choosing
 * their own wallet) gets none.
 */
function contentSecurityPolicy(env: Record<string, string>): Plugin {
  const origin = (value: string | undefined) => {
    try {
      return value ? new URL(value).origin : null;
    } catch {
      return null;
    }
  };
  const api = origin(env.VITE_DAMLNAUT_API_BASE);
  const wallet = origin(env.VITE_DAMLNAUT_WALLET_URL);
  return {
    name: 'damlnaut-csp',
    apply: 'build',
    transformIndexHtml(html) {
      if (!api || !wallet) return html;
      const policy = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        'font-src https://fonts.gstatic.com',
        "img-src 'self' data:",
        `connect-src 'self' ${api} ${wallet}`,
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; ');
      return {
        html,
        tags: [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
      };
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [contentSecurityPolicy({ ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env } as Record<string, string>)],
}));
