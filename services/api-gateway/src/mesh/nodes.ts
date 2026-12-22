import axios from 'axios';

const TIMEOUT_MS = 1500;

/** The draft every node looks at. Prices are in whole currency units here. */
export interface Draft {
  title: string;
  description: string;
  price: number;
  category: string;
  location: string;
  seller_id: string;
  imageCount: number;
  /** What live ads in the same category cost, in the same currency. */
  marketPrices: number[];
}

export type NodeData = Record<string, unknown>;

export interface NodeReport {
  service: string;
  status: 'online' | 'offline';
  durationMs: number;
  data: NodeData;
}

/** What earlier nodes answered, by node name. */
export type Answers = Record<string, NodeData | undefined>;

interface Call {
  path: string;
  /** Sent as JSON with POST; a call without a body is a GET. */
  body?: unknown;
  /** Turns an answer that is not a JSON object into one. */
  read?: (data: unknown) => NodeData;
}

interface MeshNode {
  name: string;
  language: string;
  description: string;
  env: string;
  url: string;
  call: (draft: Draft, answers: Answers) => Call;
}

const status = (): Call => ({ path: '' });

/** Nodes that only need the draft; they are asked all at once. */
export const NODES: MeshNode[] = [
  {
    name: 'Haskell-Validator',
    language: 'Haskell',
    description: 'Checks the ad against its contract',
    env: 'CONTRACT_VALIDATOR_URL',
    url: 'http://contract-validator:4035',
    call: ({ title, price, category, seller_id, location }) => ({
      path: '/validate',
      body: {
        payload: { title, price, category, seller_id, location },
        schemaName: 'listing',
      },
    }),
  },
  {
    name: 'Prolog-Fraud',
    language: 'Prolog',
    description: 'Looks for signs of fraud with logic rules',
    env: 'PROLOG_SERVICE_URL',
    url: 'http://prolog-service:4055',
    call: ({ title, price, category, seller_id, location }) => ({
      path: '/check_fraud',
      body: { title, price, category, seller_id, location },
    }),
  },
  {
    name: 'Clojure-Rules',
    language: 'Clojure',
    description: 'Rates the quality of the ad',
    env: 'CLOJURE_SERVICE_URL',
    url: 'http://clojure-service:4023',
    call: ({ title, description, price, category, location }) => ({
      path: '/rules',
      body: { title, description, price, category, location },
    }),
  },
  {
    name: 'Nim-Optimizer',
    language: 'Nim',
    description: 'Tidies the text and extracts search words',
    env: 'NIM_SERVICE_URL',
    url: 'http://nim-service:4064',
    call: ({ title, description, category, location }) => ({
      path: '/optimize',
      body: { title, description, category, location },
    }),
  },
  {
    name: 'Julia-Stats',
    language: 'Julia',
    description: 'Compares the price with live ads of the same kind',
    env: 'JULIA_SERVICE_URL',
    url: 'http://julia-service:4054',
    call: ({ price, marketPrices }) => ({
      path: '',
      body: { price, comparables: marketPrices },
    }),
  },
  {
    name: 'R-Regression',
    language: 'R',
    description: 'Fits a line through a price drop of 3% a month',
    env: 'R_SERVICE_URL',
    url: 'http://r-service:4060',
    call: ({ price }) => ({ path: `/forecast?price=${price}` }),
  },
  {
    name: 'Python-ML',
    language: 'Python',
    description: 'Suggests what goes well with it',
    env: 'ML_SERVICE_URL',
    url: 'http://ml-service:4012',
    call: ({ title, category, price, location }) => ({
      path: '/recommend',
      body: { title, category, price, location },
    }),
  },
  {
    name: 'COBOL-Ledger',
    language: 'COBOL',
    description: 'Works out the VAT, as banks do',
    env: 'COBOL_SERVICE_URL',
    url: 'http://cobol-service:4022',
    call: ({ price }) => ({
      path: `/ledger?amount_cents=${Math.round(price * 100)}`,
    }),
  },
  {
    name: 'Assembly-Fibo',
    language: 'Assembly',
    description: 'Computes a Fibonacci number from the price',
    env: 'ASSEMBLY_SERVICE_URL',
    url: 'http://assembly-service:4021',
    call: ({ price }) => ({
      path: `/verify?n=${Math.max(2, Math.min(45, Math.round(price / 100)))}`,
    }),
  },
  {
    name: 'Zig-Crypto',
    language: 'Zig',
    description: 'Fingerprints the ad with SHA-256',
    env: 'ZIG_SERVICE_URL',
    url: 'http://zig-service:4062',
    call: ({ title, price, category, seller_id, location }) => ({
      path: '/sign',
      body: { title, price, category, seller_id, location },
    }),
  },
  {
    name: 'Brainfuck-Crypt',
    language: 'Brainfuck',
    description: 'Scrambles a checksum in eight instructions',
    env: 'BRAINFUCK_SERVICE_URL',
    url: 'http://brainfuck-service:4020',
    call: ({ title, price, category, seller_id, location }) => ({
      path: '/obfuscate',
      body: { title, price, category, seller_id, location },
    }),
  },
  {
    name: 'Odin-Speed',
    language: 'Odin',
    description: 'Answers from a bare TCP socket',
    env: 'ODIN_SERVICE_URL',
    url: 'http://odin-service:4065',
    call: () => ({
      path: '/speed',
      read: (data) => ({
        service: 'odin-speed',
        signal: String(data).trim(),
      }),
    }),
  },
  {
    name: 'PHP-Legacy',
    language: 'PHP',
    description: 'Says hello like it is 1995',
    env: 'PHP_SERVICE_URL',
    url: 'http://php-service:4061',
    call: status,
  },
  {
    name: 'Swift-Mobile',
    language: 'Swift',
    description: 'Runs far away from any phone',
    env: 'SWIFT_SERVICE_URL',
    url: 'http://swift-service:4063',
    call: status,
  },
  {
    name: 'Scala-Stream',
    language: 'Scala',
    description: 'Serves requests with Pekko actors',
    env: 'SCALA_SERVICE_URL',
    url: 'http://scala-service:4058',
    call: status,
  },
];

/** Decides how the ad should look, from what the others found. */
export const LUA_NODE: MeshNode = {
  name: 'Lua-Customizer',
  language: 'Lua',
  description: 'Picks badges and colours for the ad',
  env: 'LUA_SERVICE_URL',
  url: 'http://lua-service:4059',
  call: ({ title, category, price, imageCount }, answers) => ({
    path: '/ui-rules',
    body: {
      title,
      category,
      price,
      // Prolog gives points out of 100, Lua expects a fraction.
      risk_score: Number(answers['Prolog-Fraud']?.risk_score ?? 0) / 100,
      quality_score: answers['Clojure-Rules']?.quality_score ?? 100,
      image_count: imageCount,
    },
  }),
};

/** Spreads the word once the ad is saved. */
export const ELIXIR_NODE: MeshNode = {
  name: 'Elixir-Broker',
  language: 'Elixir',
  description: 'Announces a published ad',
  env: 'ELIXIR_SERVICE_URL',
  url: 'http://elixir-service:4057',
  call: ({ category, price, seller_id }, answers) => ({
    path: '/events',
    body: {
      type: 'listing.created',
      listing_id: answers['Rust-Persist-Core']?.id,
      seller_id,
      category,
      price_cents: Math.round(price * 100),
    },
  }),
};

export async function ask(
  node: MeshNode,
  draft: Draft,
  answers: Answers = {},
): Promise<NodeReport> {
  const startedAt = Date.now();
  const { path, body, read } = node.call(draft, answers);
  const url = (process.env[node.env] || node.url) + path;
  const options = { timeout: TIMEOUT_MS };
  let online = true;
  let data: NodeData;
  try {
    const response = body
      ? await axios.post<unknown>(url, body, options)
      : await axios.get<unknown>(url, options);
    data = read ? read(response.data) : (response.data as NodeData);
  } catch {
    online = false;
    data = {};
  }
  return {
    service: node.name,
    status: online ? 'online' : 'offline',
    durationMs: Date.now() - startedAt,
    data,
  };
}
