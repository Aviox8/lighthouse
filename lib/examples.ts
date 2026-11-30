/**
 * Example queries shown in the UI.
 *
 * They live here, not inline in a component, so the test suite can assert that
 * every *published* example actually parses. Documented examples are a promise
 * to the reader; an example that the parser rejects is a bug in the docs.
 *
 * Radius is in kilometres, matching the parser.
 */

export interface ExampleQuery {
  label: string;
  query: string;
}

export const EXAMPLE_QUERIES: ExampleQuery[] = [
  { label: "cell towers in Berlin", query: "cell towers in Berlin radius:40" },
  {
    label: "data centers near London",
    query: "data centers near:London radius:60",
  },
  {
    label: "wind farms near Copenhagen",
    query: "wind farms near Copenhagen radius:120",
  },
  { label: "substations in New York", query: "type:substation in New York radius:80" },
  { label: "ports near Rotterdam", query: "type:port near:Rotterdam radius:70" },
  { label: "hospitals in Mumbai", query: "type:hospital in mumbai" },
];

export interface ParsedExample {
  input: string;
  output: string;
}

/**
 * Natural-language inputs paired with the structured form they normalise to.
 * The `output` is the documented claim; a test verifies the parser produces a
 * query that round-trips to it.
 */
export const PARSED_EXAMPLES: ParsedExample[] = [
  {
    input: "wind farms near Copenhagen radius:120",
    output: "type:wind near:copenhagen radius:120",
  },
  {
    input: "telecom towers in Karnataka",
    output: "type:telecom region:karnataka",
  },
  {
    input: "data centers operator:google",
    output: "type:data_center operator:google",
  },
];
