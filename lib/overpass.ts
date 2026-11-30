import { Asset, ASSET_TYPE_MAP } from './types';

// Public mirrors with global OSM coverage (OSM wiki, November 2026), rotated
// on every call so load is spread instead of hammering the first one.
// Do not add regional mirrors here: a Switzerland- or UK-only instance would
// return an empty result for the rest of the world and pass it off as success.
const PUBLIC_OVERPASS_APIS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

// Optional dedicated Overpass instance (overpass.ch). Set OVERPASS_CH_KEY on the
// server and it is tried first; the key stays server-side and is never logged.
const OVERPASS_CH_BASE = 'https://api.overpass.ch/v1';

interface OverpassEndpoint {
  url: string;
  label: string;
  /** Keyed instance: worth a short retry when it reports itself busy. */
  keyed?: boolean;
}

// Rotation offset for the public fleet: every request starts on a different
// mirror, so sustained usage spreads across Overpass instead of flattening one.
let publicFleetOffset = 0;

function getOverpassEndpoints(): OverpassEndpoint[] {
  const rotated = PUBLIC_OVERPASS_APIS.map(
    (_, i) => PUBLIC_OVERPASS_APIS[(i + publicFleetOffset) % PUBLIC_OVERPASS_APIS.length],
  );
  publicFleetOffset = (publicFleetOffset + 1) % PUBLIC_OVERPASS_APIS.length;

  const endpoints: OverpassEndpoint[] = rotated.map((url) => ({
    url,
    label: new URL(url).hostname,
  }));

  const key = process.env.OVERPASS_CH_KEY?.trim();
  if (key) {
    endpoints.unshift({
      url: `${OVERPASS_CH_BASE}/${encodeURIComponent(key)}/interpreter`,
      label: 'overpass.ch',
      keyed: true,
    });
  }

  return endpoints;
}

// Keep well under Vercel's 30s serverless cap, including Nominatim and JSON overhead.
const TIMEOUT_MS = 10000;
const OVERALL_BUDGET_MS = 22000;
const USER_AGENT = 'Lighthouse/1.0 (+https://github.com/Aviox8/lighthouse)';
const MAX_TAG_KEY_LENGTH = 128;
const MAX_TAG_VALUE_LENGTH = 256;

/** Cap tag sizes to keep serverless response payloads small; keys/values stay valid. */
function trimTags(tags: Record<string, string>): Record<string, string> {
  const trimmed: Record<string, string> = {};
  for (const [key, value] of Object.entries(tags)) {
    trimmed[key.slice(0, MAX_TAG_KEY_LENGTH)] = String(value).slice(0, MAX_TAG_VALUE_LENGTH);
  }
  return trimmed;
}
export const MAX_RESULTS = 5000;

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements: OverpassElement[];
  remark?: string;
}

export interface OverpassQueryResult {
  assets: Asset[];
  truncated: boolean;
  warning?: string;
}

function escapeOverpassString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Operator values are interpolated into an Overpass *regular expression*.
 * Quotes alone are not enough: `operator:.*` would match every operator in the
 * area. Escape regex metacharacters so the value matches literally.
 */
function escapeOverpassRegex(value: string): string {
  return escapeOverpassString(value).replace(/[.*+?^${}()|[\]|]/g, '\\$&');
}

function buildTagFilter(osmTags: Record<string, string | string[]>): string {
  const filters: string[] = [];
  
  for (const [key, value] of Object.entries(osmTags)) {
    if (Array.isArray(value)) {
      const regex = value.map(escapeOverpassString).join('|');
      filters.push(`["${escapeOverpassString(key)}"~"${regex}",i]`);
    } else {
      filters.push(
        `["${escapeOverpassString(key)}"="${escapeOverpassString(value)}"]`,
      );
    }
  }
  
  return filters.join('');
}

export function buildOverpassQuery(
  assetType: string,
  bbox: [number, number, number, number],
  operator?: string | null,
  areaId?: number | null
): string {
  const typeConfig = ASSET_TYPE_MAP[assetType];
  if (!typeConfig) {
    throw new Error(`Unknown asset type: ${assetType}`);
  }

  const bboxStr = `${bbox[0]},${bbox[2]},${bbox[1]},${bbox[3]}`;
  
  let operatorFilter = '';
  if (operator) {
    operatorFilter = `["operator"~"${escapeOverpassRegex(operator)}",i]`;
  }

  let locationFilter = '';
  if (areaId) {
    locationFilter = `(area:${areaId})`;
  } else {
    locationFilter = `(${bboxStr})`;
  }

  const osmTagsArray = Array.isArray(typeConfig.osmTags) ? typeConfig.osmTags : [typeConfig.osmTags];
  
  // One `nwr` statement per tag set instead of separate node/way/relation
  // statements: fewer union branches for the server to execute over a large
  // area. Measured on overpass.ch for country-sized areas: ~4.4s -> ~3.9s for
  // a single tag set, ~11.5s -> ~10.3s for three, with identical results.
  const unionParts: string[] = [];
  for (const osmTags of osmTagsArray) {
    const tagFilter = buildTagFilter(osmTags);
    unionParts.push(`  nwr${tagFilter}${operatorFilter}${locationFilter};`);
  }

  const query = `
[out:json][timeout:9][maxsize:50000000];
(
${unionParts.join('\n')}
);
out center ${MAX_RESULTS};
`.trim();

  return query;
}

export function buildMultiTypeQuery(
  bbox: [number, number, number, number],
  operator: string,
  areaId?: number | null
): string {
  const bboxStr = `${bbox[0]},${bbox[2]},${bbox[1]},${bbox[3]}`;
  
  let locationFilter = '';
  if (areaId) {
    locationFilter = `(area:${areaId})`;
  } else {
    locationFilter = `(${bboxStr})`;
  }
  
  // `nwr` instead of three statements: in a large area the 3-statement form
  // hit the server's query timeout and returned nothing, while `nwr` returned
  // the results. Cheaper either way, and never worse.
  const query = `
[out:json][timeout:9][maxsize:50000000];
(
  nwr["operator"~"${escapeOverpassRegex(operator)}",i]${locationFilter};
);
out center ${MAX_RESULTS};
`.trim();

  return query;
}

async function fetchWithTimeout(url: string, options: RequestInit, timeout: number): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    clearTimeout(timeoutId);
    return response;
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The keyed free plan runs one query at a time, so a second search started
 * while the first is still running gets a 429 (or 503 when busy). Wait for the
 * slot and retry instead of dropping to the loaded public mirrors.
 */
async function fetchWithBusyRetry(
  endpoint: OverpassEndpoint,
  options: RequestInit,
  timeout: number,
  startedAt: number,
): Promise<Response> {
  const isBusyStatus = (status: number) => status === 429 || status === 503;

  let response = await fetchWithTimeout(endpoint.url, options, timeout);

  if (!endpoint.keyed) {
    return response;
  }

  // Two attempts: the competing query usually finishes within a few seconds.
  for (let attempt = 0; attempt < 2 && isBusyStatus(response.status); attempt++) {
    const retryAfterSeconds = Number(response.headers?.get('retry-after')) || 1;
    const waitMs = Math.min(Math.max(retryAfterSeconds, 0.2) * 1000, 5000);
    const remainingMs = OVERALL_BUDGET_MS - (Date.now() - startedAt);

    if (remainingMs - waitMs < 4000) {
      break;
    }

    await sleep(waitMs);
    response = await fetchWithTimeout(
      endpoint.url,
      options,
      Math.min(timeout, OVERALL_BUDGET_MS - (Date.now() - startedAt)),
    );
  }

  return response;
}

function getResultWarning(remark: string): string {
  const normalized = remark.toLowerCase();

  if (normalized.includes('timed out') || normalized.includes('timeout')) {
    return 'The Overpass query timed out; results may be incomplete.';
  }

  if (
    normalized.includes('out of memory') ||
    normalized.includes('maxsize') ||
    normalized.includes('runtime error')
  ) {
    return 'The Overpass query exceeded server limits; results may be incomplete.';
  }

  return 'Overpass returned a partial-response warning; results may be incomplete.';
}

export async function executeQuery(query: string, options: { preferredType?: string | null } = {}): Promise<OverpassQueryResult> {
  let lastError: Error | null = null;
  const startedAt = Date.now();
  const endpoints = getOverpassEndpoints();

  for (let i = 0; i < endpoints.length; i++) {
    const endpoint = endpoints[i];
    const { label } = endpoint;
    const remainingMs = OVERALL_BUDGET_MS - (Date.now() - startedAt);
    if (remainingMs <= 1500) {
      break;
    }
    const attemptTimeout = Math.min(TIMEOUT_MS, remainingMs);

    try {
      const response = await fetchWithBusyRetry(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT
        },
        body: `data=${encodeURIComponent(query)}`
      }, attemptTimeout, startedAt);

      if (!response.ok) {
        if (response.status === 429) {
          lastError = new Error(`Rate limited by ${label}`);
          if (i < endpoints.length - 1) {
            console.warn(`Rate limited by ${label}, trying next endpoint...`);
            continue;
          }
        } else {
          lastError = new Error(`API request failed with status ${response.status}`);
          // A 5xx from a mirror means that mirror is down, not that the query
          // is wrong. Tag it so the route can answer "upstream unavailable"
          // instead of the generic "unexpected error".
          if (response.status >= 500) {
            lastError.name = 'OverpassUnavailable';
          }
          if (response.status === 401 || response.status === 403) {
            console.warn(`${label} rejected the API key (${response.status}); check OVERPASS_CH_KEY`);
          }
          if (i < endpoints.length - 1) {
            console.warn(`${label} failed (${response.status}), trying next endpoint...`);
            continue;
          }
        }
        throw lastError;
      }

      const data: OverpassResponse = await response.json();

      if (!Array.isArray(data.elements)) {
        throw new Error('Overpass returned an invalid response');
      }

      if (data.elements.length === 0 && data.remark) {
        throw new Error(`Overpass returned no elements: ${data.remark}`);
      }
      
      if (i > 0) {
        console.log(`Successfully fetched data from fallback endpoint ${label}`);
      }

      const assets = data.elements
        .filter(el => {
          const lat = el.lat ?? el.center?.lat;
          const lon = el.lon ?? el.center?.lon;
          return lat !== undefined && lon !== undefined;
        })
        .map(el => {
          const lat = el.lat ?? el.center!.lat;
          const lon = el.lon ?? el.center!.lon;
          const tags = trimTags(el.tags || {});
          
          return {
            id: `${el.type}/${el.id}`,
            name: extractName(tags),
            type: extractType(tags, options.preferredType),
            operator: tags.operator || null,
            lat,
            lon,
            tags
          };
        });

      return {
        assets,
        truncated: assets.length >= MAX_RESULTS || Boolean(data.remark),
        warning: data.remark ? getResultWarning(data.remark) : undefined,
      };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      
      if (i < endpoints.length - 1) {
        console.warn(`${label} failed: ${lastError.message}, trying next endpoint...`);
        continue;
      }
      
      throw lastError;
    }
  }

  throw lastError || new Error('All Overpass API endpoints failed');
}

function extractName(tags: Record<string, string>): string {
  return tags.name || 
         tags['name:en'] || 
         tags.ref || 
         tags.description ||
         tags.operator ||
         'Unnamed';
}

/* ---------------------------------------------------------------------------
   Result typing

   The label on a result must be drawn from the same catalog that builds the
   query, otherwise a search for "schools" returns features typed
   "infrastructure". These rules are ordered: a specific tag wins over a
   general one, so `power=generator` + `generator:source=solar` reads "solar"
   rather than "power plant".
   ------------------------------------------------------------------------- */

/** Tags that name an asset unambiguously, keyed to their catalog type. */
const TYPED_TAGS: Array<[string, string, string]> = [
  ['building', 'data_centre', 'data_center'],
  ['power', 'plant', 'power_plant'],
  ['power', 'substation', 'substation'],
  ['aeroway', 'aerodrome', 'airport'],
  ['aeroway', 'helipad', 'helipad'],
  ['aeroway', 'runway', 'runway'],
  ['aeroway', 'taxiway', 'taxiway'],
  ['aeroway', 'terminal', 'terminal'],
  ['aeroway', 'hangar', 'hangar'],
  ['man_made', 'communications_tower', 'cell_tower'],
  ['man_made', 'mast', 'mast'],
  ['man_made', 'antenna', 'antenna'],
  ['man_made', 'pipeline', 'pipeline'],
  ['man_made', 'lighthouse', 'lighthouse'],
  ['man_made', 'water_tower', 'water_tower'],
  ['man_made', 'storage_tank', 'storage_tank'],
  ['man_made', 'silo', 'silo'],
  ['man_made', 'chimney', 'chimney'],
  ['man_made', 'cooling_tower', 'cooling_tower'],
  ['man_made', 'crane', 'crane'],
  ['man_made', 'windmill', 'windmill'],
  ['man_made', 'gasometer', 'gasometer'],
  ['man_made', 'bunker', 'bunker'],
  ['man_made', 'mineshaft', 'mine'],
  ['landuse', 'port', 'port'],
  ['landuse', 'railway', 'railyard'],
  ['landuse', 'military', 'military'],
  ['landuse', 'industrial', 'industrial'],
  ['landuse', 'quarry', 'quarry'],
  ['landuse', 'landfill', 'landfill'],
  ['landuse', 'cemetery', 'cemetery'],
  ['building', 'warehouse', 'warehouse'],
  ['building', 'industrial', 'factory'],
  ['amenity', 'prison', 'prison'],
  ['amenity', 'hospital', 'hospital'],
  ['amenity', 'embassy', 'embassy'],
  ['amenity', 'school', 'school'],
  ['amenity', 'university', 'university'],
  ['amenity', 'college', 'college'],
  ['amenity', 'stadium', 'stadium'],
  ['amenity', 'fire_station', 'fire_station'],
  ['amenity', 'police', 'police'],
  ['amenity', 'courthouse', 'courthouse'],
  ['amenity', 'bank', 'bank'],
  ['amenity', 'atm', 'atm'],
  ['amenity', 'fuel', 'fuel'],
  ['amenity', 'charging_station', 'charging_station'],
  ['amenity', 'parking', 'parking'],
  ['amenity', 'library', 'library'],
  ['amenity', 'museum', 'museum'],
  ['amenity', 'theatre', 'theatre'],
  ['amenity', 'cinema', 'cinema'],
  ['amenity', 'hotel', 'hotel'],
  ['amenity', 'pharmacy', 'pharmacy'],
  ['amenity', 'clinic', 'clinic'],
  ['amenity', 'dentist', 'dentist'],
  ['amenity', 'veterinary', 'veterinary'],
  ['amenity', 'post_office', 'post_office'],
  ['amenity', 'place_of_worship', 'place_of_worship'],
  ['amenity', 'marketplace', 'marketplace'],
  ['amenity', 'recycling', 'recycling'],
  ['waterway', 'dam', 'dam'],
  ['waterway', 'waterfall', 'waterfall'],
  ['historic', 'castle', 'castle'],
  ['historic', 'fort', 'fort'],
  ['historic', 'ruins', 'ruins'],
  ['historic', 'monument', 'monument'],
  ['historic', 'memorial', 'memorial'],
  ['tourism', 'hotel', 'hotel'],
  ['tourism', 'attraction', 'attraction'],
  ['leisure', 'stadium', 'stadium'],
  ['leisure', 'park', 'park'],
  ['leisure', 'playground', 'playground'],
];

/** `railway=station` means metro or heavy rail depending on the station tag. */
function railwayType(tags: Record<string, string>): string | null {
  if (tags.railway === 'station') {
    return tags.station === 'subway' ? 'metro' : 'train_station';
  }
  if (tags.railway === 'halt') return 'halt';
  if (tags.railway === 'tram_stop') return 'tram_stop';
  if (tags.railway === 'level_crossing') return 'level_crossing';
  return null;
}

/** Aerodrome subtypes whose catalog keys are more specific than "airport". */
function aerodromeType(tags: Record<string, string>): string | null {
  if (tags.aerodrome === 'military') return 'airfield';
  return null;
}

/** Map a `generator:source` value to its catalog key (hydro → hydroelectric). */
const GENERATOR_TYPES: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const [type, config] of Object.entries(ASSET_TYPE_MAP)) {
    const tagSets = Array.isArray(config.osmTags) ? config.osmTags : [config.osmTags];
    for (const tagSet of tagSets) {
      if (tagSet.power === 'generator' && typeof tagSet['generator:source'] === 'string') {
        map[tagSet['generator:source']] = type;
      }
    }
  }
  return map;
})();

/** Map a `religion` value to its catalog key (muslim → mosque). */
const RELIGION_TYPES: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const [type, config] of Object.entries(ASSET_TYPE_MAP)) {
    const tagSets = Array.isArray(config.osmTags) ? config.osmTags : [config.osmTags];
    for (const tagSet of tagSets) {
      if (tagSet.amenity === 'place_of_worship' && typeof tagSet.religion === 'string') {
        map[tagSet.religion] = type;
      }
    }
  }
  return map;
})();

/** True when an element's tags satisfy the requested type's own tag filters. */
function matchesType(tags: Record<string, string>, type: string): boolean {
  const config = ASSET_TYPE_MAP[type];
  if (!config) return false;
  const tagSets = Array.isArray(config.osmTags) ? config.osmTags : [config.osmTags];
  return tagSets.some((tagSet) =>
    Object.entries(tagSet).every(([key, value]) =>
      Array.isArray(value) ? value.includes(tags[key]) : tags[key] === value,
    ),
  );
}

export function extractType(tags: Record<string, string>, preferredType?: string | null): string {
  // A search for `type:radio_tower` should label its results "radio_tower",
  // even though a radio tower and a telecom tower share OSM tags.
  if (preferredType && matchesType(tags, preferredType)) return preferredType;

  // Towers are typed by their purpose, not just their construction.
  if (tags['tower:type']) {
    const towerType = tags['tower:type'];
    if (towerType === 'communication' || towerType === 'telecommunications') {
      return 'telecom';
    }
    const candidate = `${towerType}_tower`;
    if (ASSET_TYPE_MAP[candidate]) return candidate;
    if (towerType === 'bell') return 'bell_tower';
    if (towerType === 'clock') return 'clock_tower';
    return 'tower';
  }

  // Generators are named by their fuel or source: solar, wind, nuclear, coal.
  if (tags.power === 'generator') {
    const source = tags['generator:source'];
    if (source && GENERATOR_TYPES[source]) return GENERATOR_TYPES[source];
    return 'power_plant';
  }

  // Places of worship are named by religion: mosque, church, temple.
  if (tags.amenity === 'place_of_worship') {
    return RELIGION_TYPES[tags.religion] ?? 'place_of_worship';
  }

  const railway = railwayType(tags);
  if (railway) return railway;

  const aerodrome = aerodromeType(tags);
  if (aerodrome) return aerodrome;

  if (tags.man_made === 'tower' || tags.man_made === 'communications_tower') {
    return 'tower';
  }

  for (const [key, value, type] of TYPED_TAGS) {
    if (tags[key] === value) return type;
  }

  // Surveillance cameras are tagged either by type or by a blanket man_made.
  if (tags.man_made === 'surveillance') return 'surveillance_camera';

  // Fall back to any catalog key whose primary tag matches exactly. This keeps
  // the list above short while still labelling the long tail correctly.
  for (const [type, config] of Object.entries(ASSET_TYPE_MAP)) {
    const tagSets = Array.isArray(config.osmTags) ? config.osmTags : [config.osmTags];
    for (const tagSet of tagSets) {
      const entries = Object.entries(tagSet);
      if (entries.length !== 1) continue;
      const [key, value] = entries[0];
      if (Array.isArray(value)) continue;
      if (tags[key] === value) return type;
    }
  }

  if (tags.building) return 'building';

  return 'infrastructure';
}

export function calculateStats(assets: Asset[]): { 
  total: number; 
  operators: Record<string, number>; 
  types: Record<string, number> 
} {
  const operators: Record<string, number> = {};
  const types: Record<string, number> = {};

  for (const asset of assets) {
    const op = asset.operator || 'Unknown';
    operators[op] = (operators[op] || 0) + 1;
    
    types[asset.type] = (types[asset.type] || 0) + 1;
  }

  return {
    total: assets.length,
    operators,
    types
  };
}
