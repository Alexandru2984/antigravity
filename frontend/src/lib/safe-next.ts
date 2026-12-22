/** Where to go after signing in. A foreign address would be an open redirect. */
export function safeNext(next: string | string[] | undefined): string {
  return typeof next === 'string' && /^\/(?![/\\])[^\\\s]*$/.test(next) ? next : '/cont';
}
