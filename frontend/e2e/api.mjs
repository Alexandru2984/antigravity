/**
 * Stands in for nginx, the gateway and the services behind it: answers /api/v1 from
 * memory and passes everything else on to Next.js.
 * usage: node e2e/api.mjs <port> <port of Next.js>
 */
import http from 'node:http';

const [port, nextPort] = process.argv.slice(2).map(Number);
const SELLER = '11111111-1111-4111-8111-111111111111';
const CATEGORIES = [
  ['sport', 'Sport și timp liber', [['biciclete', 'Biciclete']]],
  ['auto', 'Auto, moto și ambarcațiuni', [['autoturisme', 'Autoturisme']]],
];

const listings = Array.from({ length: 30 }, (_, index) => {
  const bike = index % 2 === 0;
  const at = new Date(Date.now() - (index + 1) * 3_600_000).toISOString();
  return {
    id: (index + 1).toString(16).padStart(24, '0'),
    title: bike ? `Bicicletă de oraș ${index + 1}` : `Mașină de familie ${index + 1}`,
    description: 'Rândul unu.\nRândul doi, cu <b>semne</b> & diacritice: ăîâșț.',
    price: (index + 1) * 10_000,
    currency: 'RON',
    negotiable: index % 3 === 0,
    condition: bike ? 'used' : 'new',
    category: bike ? 'sport' : 'auto',
    subcategory: bike ? 'biciclete' : 'autoturisme',
    seller_id: SELLER,
    images: [],
    location: { city: 'Cluj-Napoca', county: 'Cluj', lat: null, lng: null },
    attributes: bike ? {} : { km: 125000 },
    status: 'active',
    views: 7,
    favorites_count: 1,
    price_history: [{ price: (index + 1) * 10_000, currency: 'RON', at }],
    created_at: at,
    updated_at: at,
    expires_at: new Date(Date.now() + 2_000_000_000).toISOString(),
  };
});
const users = new Map();

function find(query) {
  const fold = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const wanted = (listing) =>
    ['category', 'subcategory', 'condition'].every((key) => !query.get(key) || query.get(key) === listing[key]) &&
    (!query.get('ids') || query.get('ids').split(',').includes(listing.id)) &&
    fold(listing.title).includes(fold(query.get('q') ?? '')) &&
    listing.price >= Number(query.get('min_price') ?? 0) &&
    listing.price <= Number(query.get('max_price') ?? Infinity);
  const found = listings.filter(wanted);
  if (query.get('sort') === 'price_desc') found.reverse();
  const [page, limit] = [Number(query.get('page') ?? 1), Number(query.get('limit') ?? 24)];
  const data = found.slice((page - 1) * limit, page * limit);
  return { data, total: found.length, page, limit, has_next: page * limit < found.length, facets: {} };
}

function session(user) {
  return { access_token: user.id, token_type: 'Bearer', expires_in: 900, user };
}

function answer(method, path, query, body, user) {
  const listing = listings.find(({ id }) => path.startsWith(`/listings/${id}`));
  if (path === '/listings/categories') {
    const data = CATEGORIES.map(([slug, name, subcategories]) => ({
      slug,
      name,
      count: listings.filter(({ category }) => category === slug).length,
      subcategories: subcategories.map(([sub, title]) => ({ slug: sub, name: title })),
    }));
    return [200, { data, total: listings.length }];
  }
  if (path === '/search' || (path === '/listings' && method === 'GET')) return [200, find(query)];
  if (path === '/search/suggest') return [200, { data: ['bicicletă de oraș'] }];
  if (path === '/polyglot-mesh/nodes') return [200, { enabled: false, nodes: [] }];
  if (path.startsWith('/feed/followers/')) return [200, { followers: 3 }];
  if (path === '/flags') return [200, { data: [] }];
  if (path === '/payments/config') return [200, { enabled: false }];
  if (path === '/listings/price-guide') return [200, { count: 9, low: 20000, median: 30000, high: 45000 }];
  if (path === `/profiles/${SELLER}`) {
    return [200, {
      id: SELLER, display_name: 'Ana Pop', bio: null, avatar_url: null, location: 'Cluj', is_verified: true,
      has_phone: true, member_since: '2026-01-10T10:00:00Z',
    }];
  }
  if (path.startsWith('/reviews/seller/')) {
    return [200, { data: [], total: 0, page: 1, has_next: false, summary: { average: null, count: 0, distribution: {} } }];
  }
  if (path === '/auth/register' || path === '/auth/login') {
    const { email, password } = JSON.parse(body);
    if (path.endsWith('login') && users.get(email)?.password !== password) {
      return [401, { error: 'unauthorized', message: 'Invalid email or password' }];
    }
    const id = users.get(email)?.id ?? crypto.randomUUID();
    const account = { id, email, roles: ['user'], is_active: true, created_at: new Date().toISOString() };
    users.set(email, { ...account, password, favorites: new Set() });
    return [200, session(account)];
  }
  if (listing && path.endsWith('/similar')) return [200, { data: listings.slice(0, 4) }];
  if (listing && path.endsWith(listing.id) && method === 'GET') return [200, listing];
  if (!user) return [path.startsWith('/listings/') ? 404 : 401, { error: 'unauthorized', message: 'Unauthorized' }];

  if (listing && path.endsWith('/favorite')) {
    if (method === 'PUT') user.favorites.add(listing.id);
    else user.favorites.delete(listing.id);
    return [204];
  }
  if (path === '/listings/favorites/ids') return [200, { data: [...user.favorites] }];
  if (path === '/listings/favorites') {
    const data = listings.filter(({ id }) => user.favorites.has(id));
    return [200, { data, total: data.length, page: 1, limit: 24, has_next: false }];
  }
  if (path === '/conversations/unread') return [200, { unread: 0 }];
  if (path === '/notifications') return [200, { data: [], unread: 0 }];
  if (path === '/me/profile') return [200, { profile: { display_name: null, avatar_url: null }, phone: null }];
  return [404, { error: 'not_found', message: `${method} ${path}` }];
}

http
  .createServer((request, response) => {
    const { method, headers, url } = request;
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (!pathname.startsWith('/api/v1/')) {
      const upstream = http.request({ port: nextPort, method, path: url, headers }, (reply) => {
        response.writeHead(reply.statusCode, reply.headers);
        reply.pipe(response);
      });
      upstream.on('error', () => response.writeHead(502).end());
      request.pipe(upstream);
      return;
    }
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const id = headers.authorization?.replace('Bearer ', '');
      const user = [...users.values()].find((account) => account.id === id);
      const [status, json] = answer(method, pathname.slice('/api/v1'.length), searchParams, body, user);
      response.writeHead(status, { 'content-type': 'application/json' }).end(json && JSON.stringify(json));
    });
  })
  .listen(port);
