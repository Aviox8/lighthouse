import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildMultiTypeQuery,
  buildOverpassQuery,
  executeQuery,
  extractType,
  MAX_RESULTS,
} from '@/lib/overpass';
import { ASSET_TYPE_MAP } from '@/lib/types';

function mockResponse(
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
    json: async () => data,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('buildOverpassQuery', () => {
  const bbox: [number, number, number, number] = [51.4, 51.6, -0.2, 0.1];

  it('caps results and includes the feature limit', () => {
    const query = buildOverpassQuery('airport', bbox);
    expect(query).toContain(`out center ${MAX_RESULTS};`);
  });

  it('escapes quotes and backslashes in operator filters', () => {
    const query = buildOverpassQuery('airport', bbox, 'Acme "Air"\\Ops');
    expect(query).toContain('Acme \\"Air\\"\\\\Ops');
  });

  it('escapes regex metacharacters so an operator cannot widen the filter', () => {
    // Without escaping, `.*` would match every operator in the area.
    const query = buildOverpassQuery('airport', bbox, '.*');
    expect(query).toContain('"\\.\\*"');
    expect(query).not.toContain('"~".*"');
  });

  it('escapes regex metacharacters in operator-only queries', () => {
    const query = buildMultiTypeQuery(bbox, 'Acme (UK) Ltd.');
    expect(query).toContain('\\(UK\\)');
    expect(query).toContain('Ltd\\.');
  });

  it('supports area-based queries', () => {
    const query = buildOverpassQuery('airport', bbox, null, 3600000000);
    expect(query).toContain('(area:3600000000)');
  });
});

describe('buildMultiTypeQuery', () => {
  it('limits and escapes operator queries', () => {
    const query = buildMultiTypeQuery(
      [0, 1, 2, 3],
      'Acme "Air"',
      3600000000,
    );
    expect(query).toContain('Acme \\"Air\\"');
    expect(query).toContain(`out center ${MAX_RESULTS};`);
  });
});

describe('extractType', () => {
  // Regression: every result used to be typed "infrastructure" unless it hit a
  // short hard-coded list, so a search for schools returned "infrastructure".
  it('labels a school as a school', () => {
    expect(extractType({ amenity: 'school' })).toBe('school');
  });

  it('names generators by their source', () => {
    expect(extractType({ power: 'generator', 'generator:source': 'solar' })).toBe(
      'solar',
    );
    expect(extractType({ power: 'generator', 'generator:source': 'hydro' })).toBe(
      'hydroelectric',
    );
  });

  it('names places of worship by religion', () => {
    expect(extractType({ amenity: 'place_of_worship', religion: 'muslim' })).toBe(
      'mosque',
    );
    expect(extractType({ amenity: 'place_of_worship' })).toBe(
      'place_of_worship',
    );
  });

  it('distinguishes metro stations from heavy rail', () => {
    expect(extractType({ railway: 'station', station: 'subway' })).toBe('metro');
    expect(extractType({ railway: 'station' })).toBe('train_station');
  });

  it('never returns an unknown type for a catalog tag set', () => {
    // Every catalog entry's own tags must map to a real catalog key (aliases
    // that share tags with a canonical type are allowed to resolve there).
    const configs = Object.entries(ASSET_TYPE_MAP);
    const infrastructure: string[] = [];

    for (const [key, config] of configs) {
      const tagSets = Array.isArray(config.osmTags)
        ? config.osmTags
        : [config.osmTags];

      for (const tagSet of tagSets) {
        const tags: Record<string, string> = {};
        for (const [tagKey, tagValue] of Object.entries(tagSet)) {
          tags[tagKey] = Array.isArray(tagValue) ? tagValue[0] : tagValue;
        }
        const result = extractType(tags);
        if (result === 'infrastructure') infrastructure.push(key);
      }
    }

    expect(infrastructure).toEqual([]);
  });

  it('honours the requested type when the tags match it', () => {
    // A radio tower and a telecom tower share OSM tags; the query decides.
    const radioTower = { man_made: 'tower', 'tower:type': 'communication' };
    expect(extractType(radioTower, 'radio_tower')).toBe('radio_tower');
    expect(extractType(radioTower, 'telecom')).toBe('telecom');
    expect(extractType(radioTower)).toBe('telecom');
  });

  it('ignores a requested type the tags do not match', () => {
    expect(extractType({ amenity: 'school' }, 'power_plant')).toBe('school');
  });

  it('falls back to building, then infrastructure', () => {
    expect(extractType({ building: 'yes' })).toBe('building');
    expect(extractType({})).toBe('infrastructure');
  });
});

describe('executeQuery', () => {
  it('normalizes nodes and way centers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse({
          elements: [
            {
              type: 'node',
              id: 1,
              lat: 51.5,
              lon: -0.1,
              tags: { name: 'Node Airport', aeroway: 'aerodrome' },
            },
            {
              type: 'way',
              id: 2,
              center: { lat: 52.5, lon: -1.1 },
              tags: { operator: 'Acme' },
            },
            {
              type: 'node',
              id: 3,
              tags: { name: 'Missing coordinates' },
            },
          ],
        }),
      ),
    );

    const result = await executeQuery('query');

    expect(result.assets).toHaveLength(2);
    expect(result.assets[0]).toMatchObject({
      id: 'node/1',
      name: 'Node Airport',
      type: 'airport',
    });
    expect(result.assets[1]).toMatchObject({
      id: 'way/2',
      name: 'Acme',
      operator: 'Acme',
    });
    expect(result.truncated).toBe(false);
  });

  it('reports a remark as a truncated partial response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockResponse({
          elements: [
            {
              type: 'node',
              id: 1,
              lat: 1,
              lon: 2,
              tags: {},
            },
          ],
          remark: 'runtime error: query timed out',
        }),
      ),
    );

    const result = await executeQuery('query');
    expect(result.truncated).toBe(true);
    expect(result.warning).toContain('timed out');
  });

  it('retries the keyed endpoint when it reports itself busy', async () => {
    vi.stubEnv('OVERPASS_CH_KEY', 'test-key');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        mockResponse({ error: 'concurrency_limit' }, 429, { 'retry-after': '0.2' }),
      )
      .mockResolvedValueOnce(mockResponse({ elements: [] }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await executeQuery('query');

    expect(result.assets).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain('/v1/test-key/interpreter');
    expect(fetchMock.mock.calls[1][0]).toBe(fetchMock.mock.calls[0][0]);
  });

  it('falls back to the next endpoint after a non-OK response', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(mockResponse({}, 429))
      .mockResolvedValueOnce(mockResponse({ elements: [] }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await executeQuery('query');

    expect(result.assets).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
