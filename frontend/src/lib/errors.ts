export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Services explain themselves in English; people get these instead. */
const BY_MESSAGE: [RegExp, string][] = [
  [/invalid email or password/i, 'E-mailul sau parola nu sunt corecte.'],
  [/account is disabled/i, 'Contul tău este suspendat. Scrie-ne dacă crezi că e o greșeală.'],
  [/too many failed attempts/i, 'Prea multe încercări greșite. Mai încearcă peste 15 minute.'],
  [/already have a pending offer/i, 'Ai deja o ofertă în așteptare la acest anunț.'],
  [/exceeds the asking price/i, 'Oferta depășește prețul cerut.'],
  [/does not accept offers/i, 'Vânzătorul nu negociază prețul.'],
  [/too many offers/i, 'Ai făcut deja prea multe oferte la acest anunț.'],
  [/buyers whose offer was accepted/i, 'Poți lăsa o recenzie doar după ce vânzătorul ți-a acceptat oferta.'],
  [/already reviewed/i, 'Ai lăsat deja o recenzie pentru acest anunț.'],
  [/cannot write to yourself|own listing|your own/i, 'Este propriul tău anunț.'],
  [/no longer accepts/i, 'Nu puteți schimba mesaje: unul dintre voi l-a blocat pe celălalt.'],
  [/no longer available|not_available/i, 'Anunțul nu mai este disponibil.'],
  [/payments_unavailable/i, 'Plata online nu este disponibilă acum.'],
  [/amount_too_(small|large)/i, 'Suma nu poate fi plătită online. Înțelege-te direct cu vânzătorul.'],
  [/at most 20 searches/i, 'Poți salva cel mult 20 de căutări.'],
  [/concurrency limit/i, 'Laboratorul e ocupat acum. Mai încearcă peste câteva secunde.'],
  [/mesh is disabled/i, 'Laboratorul e oprit pe această instalare.'],
];

const BY_STATUS: Record<number, string> = {
  0: 'Nu ajungem la server. Verifică-ți conexiunea și mai încearcă.',
  400: 'Ceva nu e completat corect.',
  401: 'Trebuie să intri în cont.',
  403: 'Nu ai voie să faci asta.',
  404: 'Nu am găsit ce cauți. Poate a fost șters.',
  409: 'S-a schimbat ceva între timp. Reîncarcă pagina și mai încearcă.',
  413: 'Fișierul este prea mare.',
  415: 'Acest tip de fișier nu este acceptat.',
  422: 'Ceva nu e completat corect.',
  429: 'Prea multe cereri într-un timp scurt. Așteaptă puțin și mai încearcă.',
};

export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Ceva nu a mers. Mai încearcă o dată.';
  const known = BY_MESSAGE.find(([pattern]) => pattern.test(`${error.code} ${error.message}`));
  return (
    known?.[1] ??
    BY_STATUS[error.status] ??
    'Serverul nu răspunde acum. Mai încearcă peste un minut.'
  );
}

export async function readError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as {
    error?: string;
    message?: string;
    detail?: string;
    details?: Record<string, unknown>;
  } | null;
  return new ApiError(
    response.status,
    body?.error ?? '',
    body?.message ?? body?.detail ?? body?.error ?? '',
    body?.details,
  );
}
