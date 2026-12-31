/** Sites the ready-made builds come from: the only addresses the optimizer window may open in the browser. */
const HOSTS = ['metabot.gg', 'timesaver.gg', 'expcarry.com'];

export function isSourceLink(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}
