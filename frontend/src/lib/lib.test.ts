import { describe, expect, it } from 'vitest';
import { attributeFields, describeAttributes } from './attributes';
import { ApiError, errorText } from './errors';
import { apiQuery, browsePath, parseBrowse } from './filters';
import { ago, count, listingIdFrom, listingPath, money, parsePrice, price, slugify } from './format';
import { safeNext } from './safe-next';

const ID = '66f0c0ffee00112233445566';

describe('prices', () => {
  it.each([
    ['1.250,50', 125050],
    ['1250.5', 125050],
    ['1.250', 125000],
    ['1 250 000', 125000000],
    ['12,5', 1250],
    ['', null],
    ['0,5,5', null],
    ['-5', null],
    ['abc', null],
  ])('reads "%s"', (text, bani) => expect(parsePrice(text)).toBe(bani));

  it('shows decimals only when there are some', () => {
    expect(money(125000, 'RON')).toBe('1.250 lei');
    expect(money(125050, 'EUR')).toBe('1.250,50 €');
    expect(price(0, 'RON')).toBe('Gratuit');
  });
});

it('puts "de" where Romanian wants it', () => {
  const ads = [0, 1, 5, 19, 20, 101, 120, 1000].map((n) => count(n, 'anunț', 'anunțuri'));
  expect(ads).toEqual([
    '0 anunțuri', '1 anunț', '5 anunțuri', '19 anunțuri', '20 de anunțuri', '101 anunțuri',
    '120 de anunțuri', '1.000 de anunțuri',
  ]);
});

it('tells how long ago something happened', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const before = (minutes: number) => ago(new Date(now - minutes * 60_000).toISOString(), now);
  expect([0, 1, 45, 60, 180, 1440, 4320].map(before)).toEqual([
    'chiar acum', 'acum 1 minut', 'acum 45 de minute', 'acum o oră', 'acum 3 ore', 'ieri', 'acum 3 zile',
  ]);
});

describe('addresses of listings', () => {
  it('carry the title and the id', () => {
    const path = listingPath({ id: ID, title: 'Mașină de spălat, 7 kg!' });
    expect(path).toBe(`/anunt/masina-de-spalat-7-kg-${ID}`);
    expect(listingIdFrom(path.replace('/anunt/', ''))).toBe(ID);
    expect(listingIdFrom(ID)).toBe(ID);
    expect(listingPath({ id: ID, title: '🚲' })).toBe(`/anunt/${ID}`);
  });

  it('refuse anything without an id', () => {
    expect(listingIdFrom('bicicleta')).toBeNull();
    expect(listingIdFrom(`${ID}-bicicleta`)).toBeNull();
    expect(slugify('x'.repeat(80))).toHaveLength(60);
  });
});

describe('browsing', () => {
  it('survives a round trip through the address bar', () => {
    const url = '/anunturi/auto/piese?q=bmw+e46&judet=Cluj&stare=folosit&pret_min=100&pret_max=500&moneda=EUR&sortare=noi&pagina=3';
    const [path, query] = url.split('?');
    const params = Object.fromEntries(new URLSearchParams(query));
    const browse = parseBrowse(path!.split('/').slice(2), params);
    expect(browse).toMatchObject({ min_price: 10000, max_price: 50000, condition: 'used', page: 3 });
    expect(browsePath(browse)).toBe(url);
  });

  it('ignores nonsense', () => {
    const browse = parseBrowse([], {
      pret_min: '-1', pret_max: '1e9', pagina: '-4', sortare: 'constructor', stare: 'toString', aproape: '91,0,5', moneda: 'XYZ',
    });
    expect(browse).toMatchObject({ min_price: null, max_price: null, page: 1, sort: 'noi', condition: null, near: null, currency: null });
    expect(browsePath(browse)).toBe('/anunturi');
  });

  it('asks the API in its own words', () => {
    const query = apiQuery(parseBrowse(['sport'], { pret_max: '900', aproape: '44.4,26.1,20' }), 24);
    expect(Object.fromEntries(query)).toEqual({
      page: '1', limit: '24', sort: 'newest', category: 'sport', currency: 'RON', max_price: '90000',
      lat: '44.4', lng: '26.1', radius_km: '20',
    });
  });
});

it('goes back only to pages of this site', () => {
  expect(safeNext('/anunt/x?a=1')).toBe('/anunt/x?a=1');
  for (const bad of [undefined, '', 'https://evil.test', '//evil.test', '/\\evil.test', '/a\\b', '/\n/evil.test', ['/a', '/b'], 'javascript:alert(1)']) {
    expect(safeNext(bad)).toBe('/cont');
  }
});

it('explains errors in Romanian', () => {
  expect(errorText(new ApiError(401, 'unauthorized', 'Invalid email or password'))).toContain('parola');
  expect(errorText(new ApiError(429, '', ''))).toContain('Prea multe');
  expect(errorText(new ApiError(502, '', '<html>'))).toContain('Serverul nu răspunde');
  expect(errorText(new TypeError('x is undefined'))).not.toContain('undefined');
});

it('asks and shows what matters in a category', () => {
  expect(attributeFields('auto', 'piese').map(({ key }) => key)).toEqual(['marca']);
  expect(attributeFields('auto', 'autoturisme').map(({ key }) => key)).toContain('km');
  expect(attributeFields('necunoscut')).toEqual([]);
  expect(describeAttributes({ km: 125000, an: 2015, garantie_extinsa: true })).toEqual([
    ['Rulaj', '125.000 km'], ['An fabricație', '2015'], ['Garantie extinsa', 'da'],
  ]);
});
