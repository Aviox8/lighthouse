import { describe, expect, it } from 'vitest';
import { buildLocationQuery, parseQuery, validateQuery } from '@/lib/parser';
import type { ParsedQuery } from '@/lib/types';
import { EXAMPLE_QUERIES, PARSED_EXAMPLES } from '@/lib/examples';

const token = (value: string) => value.trim().replace(/\s+/g, '_');

/**
 * The canonical structured form of a parsed query. Radius is only emitted for
 * proximity searches: every ParsedQuery carries a default radius, but it is
 * ignored unless there is a `near` anchor to measure from.
 */
function toStructured(parsed: ParsedQuery): string {
  return [
    parsed.type ? `type:${parsed.type}` : '',
    parsed.operator ? `operator:${token(parsed.operator)}` : '',
    parsed.near
      ? `near:${token(parsed.near)}`
      : parsed.region
        ? `region:${token(parsed.region)}`
        : '',
    parsed.country ? `country:${token(parsed.country)}` : '',
    parsed.near ? `radius:${parsed.radius}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * The examples on the homepage and docs are a documented promise. These tests
 * fail when an example stops working, which is how the old `data centers
 * near:London` example shipped broken.
 */
describe('published examples parse', () => {
  for (const example of EXAMPLE_QUERIES) {
    it(`"${example.query}" is valid`, () => {
      const parsed = parseQuery(example.query);
      const validation = validateQuery(parsed);

      expect(validation.valid, validation.error).toBe(true);
      expect(parsed.type, 'example needs an asset type').not.toBeNull();
      expect(
        buildLocationQuery(parsed),
        'example needs a resolvable location',
      ).not.toBeNull();
    });
  }

  it('every example survives a structured round-trip', () => {
    for (const example of EXAMPLE_QUERIES) {
      const parsed = parseQuery(example.query);
      const rebuilt = parseQuery(toStructured(parsed));

      expect(rebuilt.type, example.query).toBe(parsed.type);
      expect(rebuilt.operator, example.query).toBe(parsed.operator);
      expect(rebuilt.near, example.query).toBe(parsed.near);
      expect(rebuilt.region, example.query).toBe(parsed.region);
      if (parsed.near) {
        expect(rebuilt.radius, example.query).toBe(parsed.radius);
      }
    }
  });

  it('documented "output" shapes match what the parser produces', () => {
    for (const example of PARSED_EXAMPLES) {
      const parsed = parseQuery(example.input);
      expect(toStructured(parsed).toLowerCase(), example.input).toBe(
        example.output,
      );
    }
  });
});
