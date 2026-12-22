export const SITE_NAME = 'PolyMarket';
export const SITE_DESCRIPTION =
  'Anunțuri gratuite din toată România. Cumperi și vinzi direct, cu oameni din apropiere.';

/** The public address. Read at run time, so one image fits every installation. */
export function siteUrl(): string {
  // Bracket access: Next.js would otherwise freeze the build-time value.
  return (process.env['NEXT_PUBLIC_APP_URL'] || 'http://localhost:3000').replace(/\/$/, '');
}
