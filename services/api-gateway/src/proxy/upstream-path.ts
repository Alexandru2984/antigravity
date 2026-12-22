import { BadRequestException } from '@nestjs/common';

// Control characters and backslashes have no place in our API paths, and URL
// parsers disagree on how to treat them.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARACTERS = /[\u0000-\u001f\u007f\\]/;

/**
 * Builds the upstream path from an already percent-decoded route wildcard.
 *
 * Every segment is validated and re-encoded, so `..%2f`, `%3F` or `%23` in the
 * public URL can neither climb out of the service prefix nor smuggle a query
 * string to an upstream that trusts the gateway.
 */
export function buildUpstreamPath(path: string): string {
  const segments = path.split('/');
  segments.forEach((segment) => {
    if (
      segment === '.' ||
      segment === '..' ||
      FORBIDDEN_CHARACTERS.test(segment)
    ) {
      throw new BadRequestException('Invalid path');
    }
  });

  return '/' + segments.map(encodeURIComponent).join('/');
}
