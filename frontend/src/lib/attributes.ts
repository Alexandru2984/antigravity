export interface AttributeField {
  key: string;
  label: string;
  unit?: string;
  numeric?: boolean;
  options?: string[];
  /** Only for these subcategories. */
  only?: string[];
}

const FUEL = ['benzină', 'motorină', 'hibrid', 'electric', 'GPL'];
const VEHICLES = ['autoturisme', 'motociclete', 'camioane'];
const HOMES = ['apartamente', 'case', 'inchirieri'];

/** What is worth asking for in each category. Sellers may leave all of it out. */
const FIELDS: Record<string, AttributeField[]> = {
  auto: [
    { key: 'marca', label: 'Marcă' },
    { key: 'an', label: 'An fabricație', numeric: true, only: VEHICLES },
    { key: 'km', label: 'Rulaj', unit: 'km', numeric: true, only: VEHICLES },
    { key: 'combustibil', label: 'Combustibil', options: FUEL, only: VEHICLES },
    { key: 'cutie', label: 'Cutie de viteze', options: ['manuală', 'automată'], only: VEHICLES },
    { key: 'putere_cp', label: 'Putere', unit: 'CP', numeric: true, only: VEHICLES },
  ],
  imobiliare: [
    { key: 'suprafata_mp', label: 'Suprafață', unit: 'mp', numeric: true },
    { key: 'camere', label: 'Camere', numeric: true, only: HOMES },
    { key: 'etaj', label: 'Etaj', only: ['apartamente', 'inchirieri', 'spatii-comerciale'] },
    { key: 'an_constructie', label: 'An construcție', numeric: true, only: HOMES },
  ],
  electronice: [
    { key: 'marca', label: 'Marcă' },
    { key: 'model', label: 'Model' },
    { key: 'memorie', label: 'Memorie', only: ['telefoane', 'laptopuri', 'console'] },
    { key: 'garantie', label: 'Garanție' },
  ],
  moda: [
    { key: 'marca', label: 'Marcă' },
    { key: 'marime', label: 'Mărime' },
    { key: 'culoare', label: 'Culoare' },
  ],
  casa: [
    { key: 'material', label: 'Material' },
    { key: 'dimensiuni', label: 'Dimensiuni' },
  ],
  copii: [
    { key: 'marca', label: 'Marcă' },
    { key: 'varsta', label: 'Vârstă recomandată' },
  ],
  sport: [
    { key: 'marca', label: 'Marcă' },
    { key: 'marime', label: 'Mărime' },
  ],
  animale: [{ key: 'varsta', label: 'Vârstă' }],
  servicii: [{ key: 'program', label: 'Program' }],
  'locuri-munca': [
    { key: 'contract', label: 'Contract', options: ['normă întreagă', 'part-time', 'colaborare'] },
    { key: 'mod_de_lucru', label: 'Mod de lucru', options: ['la sediu', 'hibrid', 'de acasă'] },
    { key: 'experienta', label: 'Experiență' },
  ],
};

export function attributeFields(category: string, subcategory?: string | null): AttributeField[] {
  return (FIELDS[category] ?? []).filter(
    ({ only }) => !only || (subcategory != null && only.includes(subcategory)),
  );
}

const LABELS = new Map(
  Object.values(FIELDS)
    .flat()
    .map((field) => [field.key, field]),
);

/** Turns stored attributes into label and value, whoever wrote them. */
export function describeAttributes(
  attributes: Record<string, string | number | boolean>,
): [label: string, value: string][] {
  return Object.entries(attributes).map(([key, value]) => {
    const field = LABELS.get(key);
    const words = key.replaceAll('_', ' ');
    const label = field?.label ?? words.charAt(0).toUpperCase() + words.slice(1);
    if (typeof value === 'boolean') return [label, value ? 'da' : 'nu'];
    const isYear = key === 'an' || key.startsWith('an_');
    const text = typeof value === 'number' && !isYear ? value.toLocaleString('ro-RO') : String(value);
    return [label, field?.unit ? `${text} ${field.unit}` : text];
  });
}
