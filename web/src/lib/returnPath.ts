/** Authentication can return only to a known local screen, never another origin. */
export function safeReturnPath(requested: string|null, origin: string): string {
  if(!requested||requested.length>2048)return '/today';
  try {
    const target=new URL(requested,origin);
    if(target.origin!==origin)return '/today';
    if(!/^\/(?:today|tasks|shopping|contribution|us|(?:presets|events)\/(?:new|\d+)|proposals\/\d+)\/?$/.test(target.pathname))return '/today';
    return target.pathname+target.search+target.hash;
  } catch {return '/today';}
}
