/**
 * The note calculate_fare puts in front of the middleware's answer, so that AI
 * assistants quote a fare with the right caveat.
 *
 * It is built from the answer itself: its `fareStructure` (BAS.MY's rate, Rapid
 * Penang's stages, ...) and `fare.isFreeRoute` / `fare.fromTable`. A fixed text
 * drifts: this note used to say "BAS.MY uses distance-based fares (RM 0.05/km,
 * min RM 0.40)", a rule the middleware never used.
 */

/** The fare structure in the middleware's answer (only the fields read here). */
interface FareStructure {
  type?: string; // 'distance' (BAS.MY), 'staged' (Rapid Penang), 'table', 'flat', 'station-table', ...
  baseFare?: number; // RM for the first `baseDistance` km
  baseDistance?: number; // km
  perKmRate?: number; // RM for each further km or part of one
  roundTo?: number; // fares are rounded to the nearest step of this (0.1 = 10 sen)
  concessionDiscount?: number; // the share of the rate a concession fare pays (0.5 = half)
}

/** The parts of /api/fare/:area/calculate's answer this note reads. */
export interface FareAnswer {
  fare?: {
    isFreeRoute?: boolean; // Penang's CAT routes, R&F Mall's shuttle
    fromTable?: boolean; // the operator's own fare for this ride, from its fare table
  };
  fareStructure?: FareStructure;
  disclaimer?: string; // the middleware's own note for this kind of fare
}

/** BAS.MY's distance rate: the three numbers a fare is worked out from. */
type DistanceRate = FareStructure & {
  baseFare: number;
  baseDistance: number;
  perKmRate: number;
};

/** Whether the structure carries BAS.MY's distance rate (its 'distance' type, and Kota Kinabalu's 'table'). */
function hasDistanceRate(structure: FareStructure): structure is DistanceRate {
  return (
    typeof structure.baseFare === 'number' &&
    typeof structure.baseDistance === 'number' &&
    typeof structure.perKmRate === 'number'
  );
}

/** An amount in ringgit: two decimals, or three where a rate needs them (RM 0.094). */
function ringgit(amount: number): string {
  const threeDecimals = amount.toFixed(3);
  return `RM ${threeDecimals.endsWith('0') ? amount.toFixed(2) : threeDecimals}`;
}

/**
 * BAS.MY's rate in words, from the answer's own numbers. With today's numbers:
 * "BAS.MY's rate: RM 0.94 for the first 2 km, then RM 0.094 for each further km
 * or part of one, rounded to the nearest 10 sen. ..." (2 km RM 0.90, 10 km RM 1.70).
 */
function distanceRateLine(rate: DistanceRate): string {
  const roundingSen = Math.round((rate.roundTo ?? 0) * 100);
  const isRounded = roundingSen > 1; // 0.01 (or none) means the fare is kept to the sen
  let line =
    `BAS.MY's rate: ${ringgit(rate.baseFare)} for the first ${rate.baseDistance} km, ` +
    `then ${ringgit(rate.perKmRate)} for each further km or part of one` +
    (isRounded ? `, rounded to the nearest ${roundingSen} sen.` : '.');

  // The middleware takes the concession share of the rate before rounding it
  // (10 km: RM 1.692 -> adult RM 1.70, concession RM 0.846 -> RM 0.80).
  if (typeof rate.concessionDiscount === 'number') {
    const share =
      rate.concessionDiscount === 0.5 ? 'half' : `${Math.round(rate.concessionDiscount * 100)}% of`;
    line += isRounded
      ? ` Concession fares are ${share} the rate before rounding, then rounded the same way.`
      : ` Concession fares are ${share} the rate.`;
  }

  return (
    line +
    ' This is the most an operator may charge (the government fare cap bas.my publishes),' +
    ' so the fare on the bus may be lower.'
  );
}

/**
 * The disclaimer calculate_fare puts in front of the middleware's answer
 * (followed by the answer itself, under "FARE DETAILS:").
 */
export function calculateFareDisclaimer(answer: FareAnswer): string {
  const fare = answer?.fare ?? {};
  const structure = answer?.fareStructure ?? {};
  const rate = hasDistanceRate(structure) ? structure : null;

  // An estimate: the fare was worked out from the distance along the route,
  // with BAS.MY's rate or Rapid Penang's stages.
  const isEstimate =
    fare.isFreeRoute !== true &&
    fare.fromTable !== true &&
    (rate !== null || structure.type === 'staged');

  let lines: string[];
  if (isEstimate) {
    lines = [
      'This fare is an ESTIMATE based on distance traveled along the route.',
      rate ? `• ${distanceRateLine(rate)}` : '• Rapid Penang uses staged fare structure',
      '• Actual fare may vary - please confirm with the bus driver',
    ];
  } else {
    // Not worked out from distance: a free route, the operator's own fare table
    // (BAS.MY Kota Kinabalu, JKNS trains, Klang Valley rail), a flat fare (Penang
    // Ferry, Causeway Link) or Singapore's fare table. The middleware's own note
    // says which.
    lines = [answer?.disclaimer || 'Please check the fare with the operator before you travel.'];
  }

  return `
💰 FARE CALCULATION DISCLAIMER:
${lines.join('\n')}

---

FARE DETAILS:
`;
}
