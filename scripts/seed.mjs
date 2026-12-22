// Fills a running installation with demo content through its API. See seed.sh.
import { randomBytes } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

const API = process.env.SEED_API ?? 'http://127.0.0.1:4000/api/v1';

const PEOPLE = [
  { name: 'Ana Popescu', location: 'Cluj-Napoca', bio: 'Vând lucruri de care avem prea multe.' },
  { name: 'Mihai Ionescu', location: 'București', bio: 'Pasionat de tehnică și biciclete.' },
  { name: 'Ioana Radu', location: 'Timișoara', bio: 'Haine, cărți și mici comori.' },
  { name: 'Andrei Marin', location: 'Iași', bio: '' },
];

const CITIES = [
  ['Cluj-Napoca', 'Cluj', 46.77, 23.59],
  ['București', 'București', 44.43, 26.1],
  ['Timișoara', 'Timiș', 45.75, 21.23],
  ['Iași', 'Iași', 47.16, 27.59],
];

// [title, price in lei, category, subcategory, condition, colour, description, attributes]
const LISTINGS = [
  ['Dacia Logan 2019, 82.000 km', 34900, 'auto', 'autoturisme', 'used', 210, 'Unic proprietar, istoric complet la reprezentanță, fără accidente. Se vinde cu două rânduri de roți.', { an: 2019, km: 82000, combustibil: 'benzină' }],
  ['Yamaha MT-07, an 2021', 28500, 'auto', 'motociclete', 'used', 230, 'Întreținută impecabil, revizie făcută în primăvară, evacuare originală inclusă.', { an: 2021, km: 11400 }],
  ['Apartament 2 camere, zona Copou', 415000, 'imobiliare', 'apartamente', 'used', 30, 'Etaj 2 din 4, 54 mp utili, centrală proprie, balcon închis, parcare în fața blocului.', { suprafata_mp: 54, camere: 2 }],
  ['Garsonieră de închiriat, ultracentral', 1600, 'imobiliare', 'inchirieri', null, 40, 'Mobilată și utilată, disponibilă imediat. Se cere o lună garanție.', { suprafata_mp: 32 }],
  ['iPhone 14 Pro 256 GB, negru', 3150, 'electronice', 'telefoane', 'used', 265, 'Baterie 91%, fără zgârieturi, ținut mereu în husă. Cutie și cablu originale.', { memorie: '256 GB', baterie: '91%' }],
  ['Laptop ThinkPad T14, i7, 32 GB RAM', 2690, 'electronice', 'laptopuri', 'refurbished', 250, 'Recondiționat, SSD de 1 TB nou, baterie schimbată. Windows 11 activat.', { ram: '32 GB', ssd: '1 TB' }],
  ['PlayStation 5 cu două controllere', 1890, 'electronice', 'console', 'used', 220, 'Funcționează perfect. Las și trei jocuri.', { editie: 'Disc' }],
  ['Obiectiv Canon EF 50mm f/1.8', 420, 'electronice', 'foto', 'used', 200, 'Lentile curate, autofocus rapid. Îl vând pentru că am trecut pe mirrorless.', {}],
  ['Geacă de iarnă, mărimea M', 180, 'moda', 'haine', 'new', 350, 'Purtată doar la probă, cu etichetă.', { marime: 'M' }],
  ['Bocanci din piele, mărimea 42', 240, 'moda', 'incaltaminte', 'used', 20, 'Piele naturală, talpă schimbată toamna trecută.', { marime: 42 }],
  ['Canapea extensibilă, 3 locuri', 950, 'casa', 'mobilier', 'used', 150, 'Gri, ladă de depozitare, fără pete. Transportul îl asigură cumpărătorul.', { latime_cm: 220 }],
  ['Mașină de tuns iarba pe benzină', 690, 'casa', 'gradina', 'used', 110, 'Pornește la prima sfoară. Cuțit ascuțit anul acesta.', {}],
  ['Cărucior 3 în 1, albastru', 780, 'copii', 'carucioare', 'used', 205, 'Landou, parte sport și scoică auto. Husele sunt spălate.', {}],
  ['Set LEGO City, complet', 160, 'copii', 'jucarii', 'used', 50, 'Toate piesele, instrucțiuni incluse.', { piese: 743 }],
  ['Bicicletă MTB cadru 19", frâne hidraulice', 1450, 'sport', 'biciclete', 'used', 130, 'Transmisie 1x11, furcă cu blocaj, anvelope noi.', { roti: '29"', cadru: 'M/L' }],
  ['Cort de 4 persoane, impermeabil', 330, 'sport', 'camping', 'used', 95, 'Folosit de două ori. Se montează în zece minute.', { persoane: 4 }],
  ['Colecție de 40 de cărți SF', 400, 'sport', 'carti', 'used', 285, 'Asimov, Lem, Herbert și alții. Le dau doar împreună.', {}],
  ['Cușcă de transport pentru pisici', 95, 'animale', 'accesorii-animale', 'used', 60, 'Dezinfectată, cu păturică.', {}],
  ['Meditații la matematică, clasele V-XII', 90, 'servicii', 'meditatii', null, 190, 'Online sau la domiciliu. Prețul este pe oră.', {}],
  ['Montaj și reparații mobilă', 120, 'servicii', 'constructii', null, 25, 'Vin cu sculele mele. Preț pe oră, materialele separat.', {}],
];

async function call(path, { token, method, ...options } = {}) {
  const json = options.json === undefined ? {} : { body: JSON.stringify(options.json) };
  const response = await fetch(API + path, {
    method: method ?? (options.json || options.form ? 'POST' : 'GET'),
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(options.json && { 'content-type': 'application/json' }),
    },
    ...json,
    ...(options.form && { body: options.form }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

/** Draws a soft gradient with a few discs, as a stand-in for a photo. */
function picture(hue, seed) {
  const [width, height] = [960, 720];
  const discs = Array.from({ length: 4 }, (_, i) => ({
    x: width * (0.2 + 0.6 * (((seed + 1) * (i + 3) * 0.37) % 1)),
    y: height * (0.25 + 0.5 * (((seed + 1) * (i + 2) * 0.53) % 1)),
    r: 90 + ((seed * 31 + i * 57) % 120),
  }));
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0, at = 0; y < height; y++) {
    rows[at++] = 0;
    for (let x = 0; x < width; x++) {
      const inside = discs.filter((d) => (x - d.x) ** 2 + (y - d.y) ** 2 < d.r ** 2).length;
      const light = 0.86 - 0.32 * (y / height) - 0.09 * inside;
      const angle = hue + 40 * (x / width);
      for (const n of [0, 8, 4]) {
        const k = (n + angle / 30) % 12;
        const a = 0.55 * Math.min(light, 1 - light);
        rows[at++] = 255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
      }
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const password = randomBytes(12).toString('base64url');
const batch = randomBytes(3).toString('hex');
const people = [];
for (const [index, { name, location, bio }] of PEOPLE.entries()) {
  const email = `demo-${batch}-${index + 1}@example.com`;
  const { access_token: token } = await call('/auth/register', { json: { email, password } });
  const { id } = await call('/auth/me', { token });
  await call('/me/profile', { token, method: 'PUT', json: { display_name: name, location, bio } });
  people.push({ id, token, email });
}

const listings = [];
for (const [index, row] of LISTINGS.entries()) {
  const [title, lei, category, subcategory, condition, hue, description, attributes] = row;
  const seller = people[index % people.length];
  const [city, county, lat, lng] = CITIES[index % CITIES.length];
  const form = new FormData();
  form.append('file', new Blob([picture(hue, index)], { type: 'image/png' }), 'demo.png');
  const image = await call('/images/upload', { token: seller.token, form });
  const { id } = await call('/listings', {
    token: seller.token,
    json: {
      title, description, category, subcategory, condition, attributes,
      price: lei * 100,
      currency: 'RON',
      negotiable: index % 3 === 0,
      location: { city, county, lat, lng },
      image_ids: [image.key],
    },
  });
  listings.push({ id, seller, lei, negotiable: index % 3 === 0 });
}

for (const [index, person] of people.entries()) {
  const next = people[(index + 1) % people.length];
  await call(`/feed/follow/${next.id}`, { token: person.token, method: 'POST' });
  const wanted = listings.filter(({ seller }) => seller === next);
  for (const { id } of wanted.slice(0, 3)) {
    await call(`/listings/${id}/favorite`, { token: person.token, method: 'PUT' });
  }
  await call('/conversations', {
    token: person.token,
    json: { listing_id: wanted[0].id, body: 'Bună ziua! Mai este valabil anunțul?' },
  });
  const { id, lei } = wanted.find(({ negotiable }) => negotiable);
  await call('/offers', {
    token: person.token,
    json: { listing_id: id, amount: Math.round(lei * 90), message: 'Pot veni azi după el.' },
  });
}

console.log(`Added ${people.length} accounts and ${listings.length} listings.`);
console.log(`Sign in with ${people.map(({ email }) => email).join(', ')}`);
console.log(`Password: ${password}`);
