import { ParsedQuery, ASSET_TYPE_MAP, OPERATOR_ALIASES } from './types';

const TOKEN_NAMES = ['type', 'operator', 'region', 'country', 'near', 'radius'] as const;
type TokenName = (typeof TOKEN_NAMES)[number];

/**
 * Finds structured tokens anywhere in a query, not only at the start. Values
 * run to the next token or connective, so `near:New York` keeps both words
 * instead of stopping at the first space.
 */
const TOKEN_SCAN_PATTERN = new RegExp(`(?:^|\\s)(${TOKEN_NAMES.join('|')})\\s*:`, 'gi');

const TYPE_PATTERNS = [
  { pattern: /\bcell(?:phone|ular)?\s*(?:tower|mast)s?\b/i, type: 'cell_tower' },
  { pattern: /\bmobile\s*(?:phone)?\s*(?:tower|mast)s?\b/i, type: 'cell_tower' },
  { pattern: /\bradio\s*(?:tower|mast)s?\b/i, type: 'radio_tower' },
  { pattern: /\bbroadcast(?:ing)?\s*(?:tower|mast)s?\b/i, type: 'broadcast_tower' },
  { pattern: /\b(?:telecom|communication)\s*(?:tower|mast)s?\b/i, type: 'telecom' },
  { pattern: /\bdata\s*cent(?:er|re)s?\b/i, type: 'data_center' },
  { pattern: /\bpower\s*(?:plant|station)s?\b/i, type: 'power_plant' },
  { pattern: /\bsubstations?\b/i, type: 'substation' },
  { pattern: /\bports?\b/i, type: 'port' },
  { pattern: /\bharbou?rs?\b/i, type: 'harbour' },
  { pattern: /\bwarehouses?\b/i, type: 'warehouse' },
  { pattern: /\bbuildings?\b/i, type: 'building' },
  { pattern: /\bairports?\b/i, type: 'airport' },
  { pattern: /\bhelipads?\b/i, type: 'helipad' },
  { pattern: /\brail(?:way)?\s*yards?\b/i, type: 'railyard' },
  { pattern: /\brefiner(?:y|ies)\b/i, type: 'refinery' },
  { pattern: /\bpipelines?\b/i, type: 'pipeline' },
  { pattern: /\bsolar\s*(?:farm|plant|panel)s?\b/i, type: 'solar' },
  { pattern: /\bwind\s*(?:farm|turbine)s?\b/i, type: 'wind' },
  { pattern: /\bnuclear\s*(?:plant|reactor)s?\b/i, type: 'nuclear' },
  { pattern: /\bdams?\b/i, type: 'dam' },
  // Energy & Power - Additional types
  { pattern: /\bgeothermal\s*(?:plant|power|energy)?\b/i, type: 'geothermal' },
  { pattern: /\bbiogas\s*(?:plant|facility)?\b/i, type: 'biogas' },
  { pattern: /\bbiomass\s*(?:plant|power|facility)?\b/i, type: 'biomass' },
  { pattern: /\btidal\s*(?:power|plant|energy)?\b/i, type: 'tidal' },
  { pattern: /\bgas\s*(?:power\s*)?(?:plant|station)s?\b/i, type: 'gas_power' },
  { pattern: /\boil\s*(?:power\s*)?(?:plant|station)s?\b/i, type: 'oil_power' },
  { pattern: /\bcoal\s*(?:power\s*)?(?:plant|station)s?\b/i, type: 'coal' },
  { pattern: /\bhydro(?:electric)?\s*(?:plant|power|dam)?\b/i, type: 'hydroelectric' },
  { pattern: /\bpower\s*lines?\b/i, type: 'power_line' },
  { pattern: /\b(?:electricity|electric|power)\s*poles?\b/i, type: 'power_pole' },
  { pattern: /\btransformers?\b/i, type: 'transformer' },
  { pattern: /\bmilitary\s*(?:base|installation|facility)?\b/i, type: 'military' },
  { pattern: /\bprisons?\b/i, type: 'prison' },
  { pattern: /\bhospitals?\b/i, type: 'hospital' },
  { pattern: /\bembass(?:y|ies)\b/i, type: 'embassy' },
  { pattern: /\bfactor(?:y|ies)\b/i, type: 'factory' },
  { pattern: /\bindustrial\s*(?:zone|area|park)s?\b/i, type: 'industrial' },
  { pattern: /\bschools?\b/i, type: 'school' },
  { pattern: /\buniversit(?:y|ies)\b/i, type: 'university' },
  { pattern: /\bcolleges?\b/i, type: 'college' },
  { pattern: /\bstadiums?\b/i, type: 'stadium' },
  { pattern: /\bfire\s*stations?\b/i, type: 'fire_station' },
  { pattern: /\bpolice\s*(?:station)?s?\b/i, type: 'police' },
  { pattern: /\bcourthouse?s?\b/i, type: 'courthouse' },
  { pattern: /\bbanks?\b/i, type: 'bank' },
  { pattern: /\batms?\b/i, type: 'atm' },
  { pattern: /\b(?:fuel|gas|petrol)\s*stations?\b/i, type: 'fuel' },
  { pattern: /\b(?:ev\s*)?charging\s*stations?\b/i, type: 'charging_station' },
  { pattern: /\bwater\s*towers?\b/i, type: 'water_tower' },
  { pattern: /\bwater\s*(?:treatment|works)\b/i, type: 'water_treatment' },
  { pattern: /\b(?:wastewater|sewage)\s*(?:plant|treatment)?\b/i, type: 'wastewater' },
  { pattern: /\blandfills?\b/i, type: 'landfill' },
  { pattern: /\b(?:quarr(?:y|ies)|mines?)\b/i, type: 'quarry' },
  { pattern: /\boil\s*wells?\b/i, type: 'oil_well' },
  { pattern: /\bgas\s*wells?\b/i, type: 'gas_well' },
  { pattern: /\bstorage\s*tanks?\b/i, type: 'storage_tank' },
  { pattern: /\bsilos?\b/i, type: 'silo' },
  { pattern: /\bchimne(?:y|ys)\b/i, type: 'chimney' },
  { pattern: /\bcooling\s*towers?\b/i, type: 'cooling_tower' },
  { pattern: /\bclock\s*towers?\b/i, type: 'clock_tower' },
  { pattern: /\bbell\s*towers?\b/i, type: 'bell_tower' },
  { pattern: /\blighthouses?\b/i, type: 'lighthouse' },
  { pattern: /\bradars?\b/i, type: 'radar' },
  { pattern: /\b(?:surveillance|security|cctv)\s*cameras?\b/i, type: 'surveillance_camera' },
  { pattern: /\bcctv\b/i, type: 'surveillance_camera' },
  { pattern: /\bantennas?\b/i, type: 'antenna' },
  { pattern: /\bbridges?\b/i, type: 'bridge' },
  { pattern: /\btunnels?\b/i, type: 'tunnel' },
  { pattern: /\bferr(?:y|ies)\s*terminals?\b/i, type: 'ferry_terminal' },
  { pattern: /\bbus\s*stations?\b/i, type: 'bus_station' },
  { pattern: /\b(?:train|railway)\s*stations?\b/i, type: 'train_station' },
  { pattern: /\bmetro\s*(?:station)?s?\b/i, type: 'metro' },
  { pattern: /\bsubway\s*(?:station)?s?\b/i, type: 'metro' },
  { pattern: /\bparking\b/i, type: 'parking' },
  { pattern: /\bcemetar(?:y|ies)\b/i, type: 'cemetery' },
  { pattern: /\bmosques?\b/i, type: 'mosque' },
  { pattern: /\bchurche?s?\b/i, type: 'church' },
  { pattern: /\btemples?\b/i, type: 'temple' },
  { pattern: /\bsynagogues?\b/i, type: 'synagogue' },
  { pattern: /\blibrari?(?:y|es)\b/i, type: 'library' },
  { pattern: /\bmuseums?\b/i, type: 'museum' },
  { pattern: /\btheat(?:er|re)s?\b/i, type: 'theatre' },
  { pattern: /\bcinemas?\b/i, type: 'cinema' },
  { pattern: /\bhotels?\b/i, type: 'hotel' },
  { pattern: /\bpharmaci?(?:y|es)\b/i, type: 'pharmacy' },
  { pattern: /\bclinics?\b/i, type: 'clinic' },
  { pattern: /\bdentists?\b/i, type: 'dentist' },
  { pattern: /\bvets?\b/i, type: 'veterinary' },
  { pattern: /\bveterinar(?:y|ies)\b/i, type: 'veterinary' },
  { pattern: /\bpost\s*offic(?:e|es)\b/i, type: 'post_office' },
  { pattern: /\brecycling\s*(?:cent(?:er|re))?s?\b/i, type: 'recycling' },
  { pattern: /\bobservator(?:y|ies)\b/i, type: 'observatory' },
  { pattern: /\bcranes?\b/i, type: 'crane' },
  { pattern: /\bwindmills?\b/i, type: 'windmill' },
  { pattern: /\bwatermills?\b/i, type: 'watermill' },
  { pattern: /\bgasometers?\b/i, type: 'gasometer' },
  { pattern: /\bbunkers?\b/i, type: 'bunker' },
  { pattern: /\bbarracks\b/i, type: 'barracks' },
  { pattern: /\bairfields?\b/i, type: 'airfield' },
  { pattern: /\bnaval\s*bases?\b/i, type: 'naval_base' },
  { pattern: /\b(?:firing|shooting)\s*ranges?\b/i, type: 'range' },
  { pattern: /\bcheckpoints?\b/i, type: 'checkpoint' },
  { pattern: /\bborder\s*(?:control|crossing)s?\b/i, type: 'border_control' },
  // Emergency Services
  { pattern: /\bambulance\s*(?:station|depot|base)s?\b/i, type: 'ambulance_station' },
  { pattern: /\brescue\s*(?:station|team|base)s?\b/i, type: 'rescue_station' },
  { pattern: /\blifeguard\s*(?:station|tower|post)s?\b/i, type: 'lifeguard' },
  { pattern: /\bfire\s*hydrants?\b/i, type: 'fire_hydrant' },
  { pattern: /\b(?:emergency|sos)\s*(?:phone|call\s*box)s?\b/i, type: 'emergency_phone' },
  { pattern: /\bcoast\s*guards?\s*(?:station|base)?\b/i, type: 'coast_guard' },
  // Transportation - Aviation
  { pattern: /\btaxiways?\b/i, type: 'taxiway' },
  { pattern: /\brunways?\b/i, type: 'runway' },
  { pattern: /\b(?:airport|airline)?\s*terminals?\b/i, type: 'terminal' },
  { pattern: /\bhangars?\b/i, type: 'hangar' },
  { pattern: /\b(?:atc|control)\s*towers?\b/i, type: 'atc_tower' },
  { pattern: /\bair\s*traffic\s*control\s*towers?\b/i, type: 'atc_tower' },
  // Transportation - Maritime
  { pattern: /\bdocks?\b/i, type: 'dock' },
  { pattern: /\bmarinas?\b/i, type: 'marina' },
  { pattern: /\bshipyards?\b/i, type: 'shipyard' },
  { pattern: /\bseaports?\b/i, type: 'seaport' },
  // Transportation - Rail & Road
  { pattern: /\btram\s*(?:stop|station)s?\b/i, type: 'tram_stop' },
  { pattern: /\b(?:railway|train)\s*halts?\b/i, type: 'halt' },
  { pattern: /\blevel\s*crossings?\b/i, type: 'level_crossing' },
  { pattern: /\b(?:railroad|railway)\s*crossings?\b/i, type: 'level_crossing' },
  { pattern: /\btoll\s*(?:booth|plaza|station)s?\b/i, type: 'toll_booth' },
  { pattern: /\bweigh\s*(?:station|bridge)s?\b/i, type: 'weigh_station' },
  { pattern: /\brest\s*(?:area|stop)s?\b/i, type: 'rest_area' },
  { pattern: /\bservice\s*(?:area|station|plaza)s?\b/i, type: 'service_area' },
  // Cable Transport
  { pattern: /\b(?:cable\s*car|aerial\s*tramway)s?\b/i, type: 'aerialway' },
  { pattern: /\bgondolas?\b/i, type: 'gondola' },
  { pattern: /\bfuniculars?\b/i, type: 'funicular' },
  { pattern: /\bchairlifts?\b/i, type: 'chairlift' },
  // Maritime additions
  { pattern: /\bpiers?\b/i, type: 'pier' },
  { pattern: /\bjett(?:y|ies)\b/i, type: 'jetty' },
  { pattern: /\bslipways?\b/i, type: 'slipway' },
  { pattern: /\bboat\s*lifts?\b/i, type: 'boat_lift' },
  { pattern: /\bmoorings?\b/i, type: 'mooring' },
  // Public Utilities
  { pattern: /\bbicycle\s*(?:parking|rack)s?\b/i, type: 'bicycle_parking' },
  { pattern: /\b(?:drinking\s*water|water\s*fountain)s?\b/i, type: 'drinking_water' },
  { pattern: /\bpublic\s*toilets?\b/i, type: 'public_toilet' },
  { pattern: /\bbenches?\b/i, type: 'bench' },
  { pattern: /\b(?:waste|trash|rubbish)\s*(?:basket|bin)s?\b/i, type: 'waste_basket' },
  // Energy Storage
  { pattern: /\bbattery\s*storage\b/i, type: 'battery_storage' },
  { pattern: /\bpower\s*converters?\b/i, type: 'converter' },
  { pattern: /\bpower\s*switch(?:es)?\b/i, type: 'switch' },
  // Street Infrastructure
  { pattern: /\bstreet\s*(?:lamp|light)s?\b/i, type: 'street_lamp' },
  { pattern: /\btraffic\s*(?:signal|light)s?\b/i, type: 'traffic_signals' },
  // Emergency additions
  { pattern: /\b(?:emergency\s*)?sirens?\b/i, type: 'siren' },
  { pattern: /\bdefibrillators?\b/i, type: 'defibrillator' },
  { pattern: /\bassembly\s*points?\b/i, type: 'assembly_point' },
  { pattern: /\blife\s*rings?\b/i, type: 'life_ring' },
  // Tourism
  { pattern: /\btourist\s*information\b/i, type: 'information' },
  { pattern: /\bpicnic\s*(?:site|area)s?\b/i, type: 'picnic_site' },
  // Commercial
  { pattern: /\bsupermarkets?\b/i, type: 'supermarket' },
  { pattern: /\b(?:shopping\s*)?malls?\b/i, type: 'mall' },
  { pattern: /\bmarketplaces?\b/i, type: 'marketplace' },
  // Shared Mobility
  { pattern: /\b(?:bike|bicycle)\s*(?:rental|sharing)\b/i, type: 'bicycle_rental' },
  { pattern: /\bcar\s*sharing\b/i, type: 'car_sharing' },
  // Science
  { pattern: /\bplanetariums?\b/i, type: 'planetarium' },
  { pattern: /\blaborator(?:y|ies)\b/i, type: 'laboratory' },
  // Construction
  { pattern: /\bconstruction\s*sites?\b/i, type: 'construction_site' },
  // Food Production
  { pattern: /\bwiner(?:y|ies)\b/i, type: 'winery' },
  { pattern: /\bbaker(?:y|ies)\b/i, type: 'bakery' },
  { pattern: /\bdair(?:y|ies)\b/i, type: 'dairy' },
  // Transport Services
  { pattern: /\btaxi\s*(?:stand|rank)s?\b/i, type: 'taxi_stand' },
  { pattern: /\bbicycle\s*repair\b/i, type: 'bicycle_repair' },
  { pattern: /\bcar\s*wash(?:es)?\b/i, type: 'car_wash' },
  // Postal
  { pattern: /\bpost\s*box(?:es)?\b/i, type: 'post_box' },
  { pattern: /\bpublic\s*telephone?s?\b/i, type: 'telephone' },
  { pattern: /\bphone\s*booth?s?\b/i, type: 'telephone' },
  // Community
  { pattern: /\bcommunity\s*cent(?:er|re)s?\b/i, type: 'community_centre' },
  { pattern: /\bsocial\s*facilit(?:y|ies)\b/i, type: 'social_facility' },
  { pattern: /\bshelters?\b/i, type: 'shelter' },
  // Food Services
  { pattern: /\brestaurants?\b/i, type: 'restaurant' },
  { pattern: /\bcaf[eé]s?\b/i, type: 'cafe' },
  { pattern: /\bfast\s*food\b/i, type: 'fast_food' },
  // Recreation
  { pattern: /\bplaygrounds?\b/i, type: 'playground' },
  { pattern: /\bparks?\b/i, type: 'park' },
  { pattern: /\b(?:sports\s*)?pitch(?:es)?\b/i, type: 'pitch' },
  // Water Features
  { pattern: /\bfountains?\b/i, type: 'fountain' },
  { pattern: /\bwaterfalls?\b/i, type: 'waterfall' },
  { pattern: /\bhot\s*springs?\b/i, type: 'hot_spring' },
  // Monitoring
  { pattern: /\bmonitoring\s*stations?\b/i, type: 'monitoring_station' },
  { pattern: /\bweather\s*stations?\b/i, type: 'weather_station' },
  // Generic fallbacks must stay last so specific tower/mast patterns win.
  { pattern: /\btowers?\b/i, type: 'telecom' },
  { pattern: /\bmasts?\b/i, type: 'mast' }
];

const NEAR_PATTERN = /\bnear\s+(.+?)(?:\s+(?:in|within|radius)|$)/i;
const IN_PATTERN = /\bin\s+(.+?)(?:\s+(?:near|within|radius)|$)/i;
const RADIUS_PATTERN = /(?:within|radius)\s*[:=]?\s*(\d+)\s*(?:km|kilometers?|kilometres?)?/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Split a query into structured tokens and free text.
 *
 * Values extend to the next token, but stop at a connective word so that
 * "type:port near Rotterdam" keeps "near Rotterdam" as free text. Text that
 * belongs to no token — including everything after a connective — is returned
 * separately as `freeText`.
 */
function scanTokens(query: string): {
  tokens: Partial<Record<TokenName, string>>;
  freeText: string;
} {
  const matches = [...query.matchAll(TOKEN_SCAN_PATTERN)];
  const tokens: Partial<Record<TokenName, string>> = {};

  if (matches.length === 0) {
    return { tokens, freeText: query };
  }

  const freeParts: string[] = [];
  // Anything before the first token is free text (handles "data centers near:London").
  freeParts.push(query.slice(0, matches[0].index));

  // Where a token's value must stop: the next token, a connective, or the end.
  const CONNECTOR = /\b(?:in|near|within|around|at|radius)\b/i;

  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const name = match[1].toLowerCase() as TokenName;
    const valueStart = (match.index ?? 0) + match[0].length;
    const valueEnd = i + 1 < matches.length ? matches[i + 1].index : query.length;
    const raw = query.slice(valueStart, valueEnd);

    // radius is numeric: take the leading digits only. First one wins.
    if (name === 'radius') {
      const digits = raw.match(/\d+/);
      if (digits && !tokens.radius) tokens.radius = digits[0];
      continue;
    }

    const connector = raw.search(CONNECTOR);
    const value = (connector >= 0 ? raw.slice(0, connector) : raw).trim();

    if (value && !tokens[name]) tokens[name] = value;

    // Text after the connector is free text again ("in New York", "near Rotterdam").
    if (connector >= 0) freeParts.push(raw.slice(connector));
  }

  return { tokens, freeText: freeParts.join(' ').trim() };
}

/** True when text is a usable place name rather than token debris. */
function looksGeographic(value: string | null): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length < 3 || trimmed.length >= 100) return false;
  // Reject fragments like "operator:" or "near:London radius:60" that survive
  // token stripping when the grammar is malformed.
  if (/[:=]/.test(trimmed)) return false;
  // Reject structured tokens that leaked into a value ("type:substation").
  if (new RegExp(`^(?:${TOKEN_NAMES.join('|')})\\b`, 'i').test(trimmed)) return false;
  // Require at least one letter so stray numbers do not geocode.
  return /\p{L}/u.test(trimmed);
}

function parseStructured(query: string): ParsedQuery {
  const result: ParsedQuery = {
    type: null,
    operator: null,
    region: null,
    country: null,
    near: null,
    radius: 50,
    raw: query
  };

  const { tokens, freeText } = scanTokens(query);
  if (tokens.type) {
    const typeKey = tokens.type.toLowerCase().replace(/\s+/g, '_');
    if (ASSET_TYPE_MAP[typeKey]) {
      result.type = typeKey;
    }
  }

  if (tokens.operator) {
    result.operator = tokens.operator.toLowerCase().replace(/_/g, ' ').trim() || null;
  }

  if (tokens.region) {
    result.region = tokens.region.replace(/_/g, ' ').trim() || null;
  }

  if (tokens.country) {
    result.country = tokens.country.replace(/_/g, ' ').trim() || null;
  }

  if (tokens.near) {
    result.near = tokens.near.replace(/_/g, ' ').trim() || null;
  }

  if (tokens.radius && /^\d+$/.test(tokens.radius)) {
    result.radius = Math.min(parseInt(tokens.radius, 10), 500);
  }

  // Structured tokens are not the whole grammar: accept free text like
  // "type:hospital in berlin" by reading geographic scope from what remains.
  if (freeText) {
    const remainderRadius = freeText.match(RADIUS_PATTERN);
    if (remainderRadius) {
      result.radius = Math.min(parseInt(remainderRadius[1], 10), 500);
    }
    const locationSource = remainderRadius
      ? freeText.replace(RADIUS_PATTERN, ' ')
      : freeText;
    const location = extractLocation(locationSource);
    if (!result.region && looksGeographic(location.region)) {
      result.region = location.region;
    }
    if (!result.near && looksGeographic(location.near)) {
      result.near = location.near;
    }

    // A type or operator named in the free text still counts: "near:London
    // power plants" is a power-plant search.
    if (!result.type) result.type = extractType(locationSource);
    if (!result.operator) {
      result.operator = extractOperator(locationSource, location);
    }
  }

  return result;
}

function extractOperator(query: string, location: { region: string | null; near: string | null }): string | null {
  // An alias inside the place name belongs to the place, not the operator:
  // "power plants in orange county" is Orange County, not Orange the telco.
  let searchable = query;
  for (const place of [location.near, location.region]) {
    if (!place) continue;
    searchable = searchable.replace(
      new RegExp(`\\b${escapeRegExp(place).replace(/\\ /g, '\\s+')}\\b`, 'i'),
      ' ',
    );
  }

  // Bare brand words are also ordinary English ("apple orchards", "meta
  // analysis"), and a brand inside a place name belongs to the place. So only
  // treat a word as an operator when it is immediately followed by an
  // asset-type word: "orange towers" matches, "apple orchards" does not.
  const TYPE_WORDS = [
    'towers?', 'masts?', 'plants?', 'stations?', 'substations?', 'networks?',
    'infrastructure', 'sites?', 'facilit(?:y|ies)', 'data\\s*cent(?:er|re)s?',
  ];

  for (const [canonical, aliases] of Object.entries(OPERATOR_ALIASES)) {
    for (const name of [canonical, ...aliases]) {
      const pattern = new RegExp(
        `\\b${escapeRegExp(name)}\\b(?:\\s+\\w+){0,2}?\\s+(?:${TYPE_WORDS.join('|')})\\b`,
        'i',
      );
      if (pattern.test(searchable)) return canonical;
    }
  }

  return null;
}

function extractType(query: string): string | null {
  for (const { pattern, type } of TYPE_PATTERNS) {
    if (pattern.test(query)) {
      return type;
    }
  }
  return null;
}

function extractLocation(query: string): { region: string | null; near: string | null } {
  // Strip only asset-type words; operator aliases stay put so a place that
  // shares a name with a brand keeps its full name.
  let cleanedQuery = query;

  for (const { pattern } of TYPE_PATTERNS) {
    cleanedQuery = cleanedQuery.replace(
      new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`),
      ' ',
    );
  }

  const nearMatch = query.match(NEAR_PATTERN);
  if (nearMatch) {
    return { region: null, near: nearMatch[1].trim() };
  }

  const inMatch = cleanedQuery.match(IN_PATTERN);
  if (inMatch) {
    return { region: inMatch[1].trim(), near: null };
  }

  cleanedQuery = cleanedQuery
    .replace(/\b(the|a|an|all|show|find|search|get|list)\b/gi, '')
    .replace(/^\s*(?:at|in|near|around|within)\b\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleanedQuery.length > 2 && cleanedQuery.length < 100) {
    return { region: cleanedQuery, near: null };
  }

  return { region: null, near: null };
}

function parseNatural(query: string): ParsedQuery {
  const result: ParsedQuery = {
    type: null,
    operator: null,
    region: null,
    country: null,
    near: null,
    radius: 50,
    raw: query
  };

  result.type = extractType(query);

  const location = extractLocation(query);
  result.region = location.region;
  result.near = location.near;

  result.operator = extractOperator(query, location);

  const radiusMatch = query.match(RADIUS_PATTERN);
  if (radiusMatch) {
    result.radius = Math.min(parseInt(radiusMatch[1], 10), 500);
  }

  return result;
}

/**
 * One grammar for every query.
 *
 * Structured tokens are pulled out first wherever they appear, then the
 * remaining free text is read as a natural-language query. This is what makes
 * `data centers near:London radius:60` work: the `near:`/`radius:` tokens are
 * handled by the token pass and the leading "data centers" by the natural pass.
 */
export function parseQuery(query: string): ParsedQuery {
  const trimmed = query.trim();

  if (!trimmed) {
    return {
      type: null,
      operator: null,
      region: null,
      country: null,
      near: null,
      radius: 50,
      raw: ''
    };
  }

  // Pull tokens out wherever they appear; the rest is natural language.
  const { tokens, freeText } = scanTokens(trimmed);

  const hasTokens = Object.keys(tokens).length > 0;

  if (!hasTokens) {
    return parseNatural(trimmed);
  }

  const result = parseStructured(trimmed);

  // For mixed queries, let the natural pass fill anything the tokens left null.
  if (freeText) {
    const natural = parseNatural(freeText);
    result.type ??= natural.type;
    result.operator ??= natural.operator;
    result.region ??= natural.region;
    result.near ??= natural.near;
  }

  return result;
}

export function buildLocationQuery(parsed: ParsedQuery): string | null {
  const base = parsed.near || parsed.region;
  const parts = [base, parsed.country].filter(
    (part): part is string => Boolean(part && part.trim()),
  );

  if (parts.length > 0) {
    return parts.join(', ');
  }

  return parsed.country;
}

export function validateQuery(parsed: ParsedQuery): { valid: boolean; error?: string } {
  if (!parsed.type && !parsed.operator) {
    return {
      valid: false,
      error: 'Query must specify an asset type or operator. Examples: "telecom towers in karnataka" or "type:data_center operator:google"'
    };
  }

  if (!parsed.region && !parsed.near && !parsed.country) {
    return {
      valid: false,
      error: 'Query must specify a geographic scope. Examples: "in mumbai", "near delhi", or "region:karnataka"'
    };
  }

  return { valid: true };
}
