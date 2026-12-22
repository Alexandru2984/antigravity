import { describe, expect, it } from 'vitest';
import type { Message } from '@/lib/types';
import { niceMax } from './admin/columns';
import { mergeMessages } from './chat';
import { describeNotification } from './notification-text';
import { pageNumbers } from './pagination';
import { deviceName } from './security';

it('keeps page numbers short', () => {
  expect(pageNumbers(1, 1)).toEqual([1]);
  expect(pageNumbers(1, 9)).toEqual([1, 2, null, 9]);
  expect(pageNumbers(5, 9)).toEqual([1, null, 4, 5, 6, null, 9]);
});

it('shows a message once, newest first', () => {
  const message = (id: string, second: number, read = false) =>
    ({ id, created_at: `2026-12-22T10:00:0${second}Z`, read }) as Message;
  const merged = mergeMessages([message('b', 2), message('a', 1)], [message('c', 3), message('a', 1, true)]);
  expect(merged.map(({ id }) => id)).toEqual(['c', 'b', 'a']);
  expect(merged[2]?.read).toBe(true);
});

describe('notifications', () => {
  const describe_ = (type: string, data = {}) => describeNotification({ id: '1', type, data, created_at: '', read: false });

  it('say what happened and lead there', () => {
    expect(describe_('price_drop', { title: 'Bicicletă', old_price: 50000, price: 40000, currency: 'RON', listing_id: 'x' })).toEqual({
      text: '„Bicicletă” s-a ieftinit de la 500 lei la 400 lei',
      href: '/anunt/x',
    });
  });

  it('do not break on kinds they do not know', () => {
    expect(describe_('brand_new')).toEqual({ text: 'Ai o notificare nouă', href: '/notificari' });
  });
});

it('names devices the way people do', () => {
  expect(deviceName('Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36')).toBe('Chrome pe Android');
  expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26.0 Safari/604.1')).toBe('Safari pe iPhone');
  expect(deviceName('curl/8')).toBe('Dispozitiv necunoscut');
  expect(deviceName(null)).toBe('Dispozitiv necunoscut');
});

it('ends chart axes on clean numbers', () => {
  expect([0, 3, 9, 13, 57, 250, 999].map(niceMax)).toEqual([4, 4, 10, 20, 60, 400, 1000]);
});
