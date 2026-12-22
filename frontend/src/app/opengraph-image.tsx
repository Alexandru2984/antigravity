import { ImageResponse } from 'next/og';
import { SITE_NAME } from '@/lib/site';

export const alt = `${SITE_NAME} – anunțuri gratuite din România`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', background: '#0a6a4b', color: '#fff', padding: 80, alignItems: 'center' }}>
        <svg width="300" height="300" viewBox="0 0 32 32">
          <path d="M2 16 11 4h16a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H11z" fill="#ffcb36" />
          <circle cx="11" cy="16" r="2.6" fill="#251c00" />
          <path d="M18 11.5h6M18 16h6M18 20.5h4" stroke="#251c00" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 60 }}>
          <div style={{ fontSize: 92, fontWeight: 700 }}>{SITE_NAME}</div>
          <div style={{ fontSize: 42, marginTop: 12 }}>Vinzi și cumperi direct, gratuit</div>
        </div>
      </div>
    ),
    size,
  );
}
