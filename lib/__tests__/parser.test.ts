import { describe, expect, it } from 'vitest';
import { buildLocationQuery, parseQuery, validateQuery } from '@/lib/parser';

describe('parseQuery type matching', () => {
  it('prioritizes specific tower types over the generic fallback', () => {
    expect(parseQuery('clock towers in london').type).toBe('clock_tower');
    expect(parseQuery('bell towers in rome').type).toBe('bell_tower');
    expect(parseQuery('control towers at heathrow').type).toBe('atc_tower');
  });

  it('keeps the generic tower fallback for plain tower queries', () => {
    expect(parseQuery('towers in dubai').type).toBe('telecom');
    expect(parseQuery('masts in delhi').type).toBe('mast');
  });
});

describe('parseQuery operator aliases', () => {
  it('matches operator aliases as whole words', () => {
    expect(parseQuery('vodafone towers in delhi').operator).toBe('vodafone');
    expect(parseQuery('airports in vienna').operator).toBeNull();
    expect(parseQuery('airports in victoria').operator).toBeNull();
  });

  it('keeps the location when removing aliases', () => {
    const parsed = parseQuery('vodafone towers near mumbai');
    expect(parsed.operator).toBe('vodafone');
    expect(buildLocationQuery(parsed)).toBe('mumbai');
  });
});

describe('buildLocationQuery', () => {
  it('combines a region with a structured country', () => {
    const parsed = parseQuery('type:airport region:bavaria country:germany');
    expect(buildLocationQuery(parsed)).toBe('bavaria, germany');
  });

  it('returns a standalone structured country', () => {
    const parsed = parseQuery('type:airport country:india');
    expect(buildLocationQuery(parsed)).toBe('india');
  });
});

describe('validateQuery', () => {
  it('requires a type or operator and a location', () => {
    expect(validateQuery(parseQuery('towers in dubai')).valid).toBe(true);
    expect(validateQuery(parseQuery('towers')).valid).toBe(false);
    expect(validateQuery(parseQuery('in dubai')).valid).toBe(false);
  });
});

describe('structured queries with free-text scope', () => {
  it('reads the geographic scope out of the token remainder', () => {
    const parsed = parseQuery('type:substation in New York radius:80');
    expect(parsed.type).toBe('substation');
    expect(parsed.region).toBe('New York');
    expect(parsed.radius).toBe(80);
    expect(validateQuery(parsed).valid).toBe(true);
  });

  it('supports natural "in" phrases without structured radius', () => {
    const parsed = parseQuery('type:hospital in mumbai');
    expect(parsed.type).toBe('hospital');
    expect(parsed.region).toBe('mumbai');
    expect(validateQuery(parsed).valid).toBe(true);
  });

  it('honours near phrases and "within" radius in mixed queries', () => {
    const parsed = parseQuery('type:port near Rotterdam within 30');
    expect(parsed.near).toBe('Rotterdam');
    expect(parsed.radius).toBe(30);
    expect(validateQuery(parsed).valid).toBe(true);
  });

  it('keeps structured tokens when the remainder is empty', () => {
    const parsed = parseQuery('type:airport region:california country:usa radius:150');
    expect(parsed.region).toBe('california');
    expect(parsed.country).toBe('usa');
    expect(parsed.radius).toBe(150);
    expect(validateQuery(parsed).valid).toBe(true);
  });

  it('does not over-capture "radius" into the region', () => {
    const parsed = parseQuery('towers in london radius:40');
    expect(parsed.region).toBe('london');
    expect(parsed.radius).toBe(40);
  });
});

describe('mixed structured + natural grammar', () => {
  // Regression: the two grammars used to disagree, so a structured token in
  // the middle of a natural query was silently swallowed into the place name.
  it('reads a trailing near: token after natural text', () => {
    const parsed = parseQuery('data centers near:London radius:60');
    expect(parsed.type).toBe('data_center');
    expect(parsed.near).toBe('London');
    expect(parsed.region).toBeNull();
    expect(parsed.radius).toBe(60);
    expect(validateQuery(parsed).valid).toBe(true);
  });

  it('keeps multi-word token values together', () => {
    const parsed = parseQuery('type:hospital near:New York');
    expect(parsed.type).toBe('hospital');
    expect(parsed.near).toBe('New York');
  });

  it('accepts underscores in token values', () => {
    expect(parseQuery('type:hospital near:new_york').near).toBe('new york');
  });

  it('takes the first of duplicate radius tokens', () => {
    expect(parseQuery('towers in london radius:40 radius:90').radius).toBe(40);
  });

  it('does not read a structured operator as a place name', () => {
    const parsed = parseQuery('data centers operator:google');
    expect(parsed.type).toBe('data_center');
    expect(parsed.operator).toBe('google');
    expect(parsed.region).toBeNull();
    // No location at all, so the request is rejected rather than guessed.
    expect(validateQuery(parsed).valid).toBe(false);
  });
});

describe('place names that look like operators', () => {
  // Regression: aliases were matched anywhere, so "orange county" became the
  // operator Orange and the county disappeared.
  it('keeps a brand-shaped place name intact', () => {
    const parsed = parseQuery('power plants in orange county');
    expect(parsed.type).toBe('power_plant');
    expect(parsed.operator).toBeNull();
    expect(parsed.region).toBe('orange county');
  });

  it('still detects an operator sitting next to an asset word', () => {
    const parsed = parseQuery('vodafone towers in delhi');
    expect(parsed.operator).toBe('vodafone');
    expect(parsed.region).toBe('delhi');
  });

  it('does not treat an ordinary English word as an operator', () => {
    expect(parseQuery('apple orchards in washington').operator).toBeNull();
  });
});
