/** First screen after signing in: the register on pos.*, the dashboard elsewhere. */
export const homePath = (hostname = window.location.hostname) =>
  hostname.startsWith('pos.') ? '/pos' : '/dashboard';
