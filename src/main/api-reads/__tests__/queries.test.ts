// queries.test.ts
import { describe, expect, it } from 'vitest';
import { queries } from '../queries';

type Json = Record<string, unknown>;

const scalar = (name: string): Json => ({ kind: 'SCALAR', name, ofType: null });
const object = (name: string): Json => ({ kind: 'OBJECT', name, ofType: null });
const enumeration = (name: string): Json => ({ kind: 'ENUM', name, ofType: null });
const list = (ofType: unknown): Json => ({ kind: 'LIST', name: null, ofType });
const nonNull = (ofType: unknown): Json => ({ kind: 'NON_NULL', name: null, ofType });

function field(name: string, type: unknown, overrides: Json = {}): Json {
  return { name, args: [], type, isDeprecated: false, deprecationReason: null, ...overrides };
}

function type(name: string, kind: string, fields: unknown[]): Json {
  return { kind, name, fields };
}

function introspection(queryFields: unknown[], otherTypes: unknown[] = [], overrides: Json = {}): Json {
  return {
    data: {
      __schema: {
        queryType: { name: 'Query' },
        types: [type('Query', 'OBJECT', queryFields), ...otherTypes],
        ...overrides,
      },
    },
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

describe('queries', () => {
  describe('input shape', () => {
    it('returns an empty array for non-object input', () => {
      for (const input of [null, undefined, 42, 'text', true, [], ['data']]) {
        expect(queries(input)).toEqual([]);
      }
    });

    it('returns an empty array when __schema is absent or malformed', () => {
      expect(queries({})).toEqual([]);
      expect(queries({ data: null })).toEqual([]);
      expect(queries({ data: {} })).toEqual([]);
      expect(queries({ data: { errors: [{ message: 'boom' }] } })).toEqual([]);
      expect(queries({ data: { __schema: 'nope' } })).toEqual([]);
      expect(queries({ __schema: [] })).toEqual([]);
    });

    it('reads __schema under data and at the root, preferring data', () => {
      const viaData = introspection([field('total', scalar('Int'))]);
      const viaRoot = { __schema: (viaData.data as Json).__schema };
      const other = introspection([field('other', scalar('Int'))]);
      const both = { data: viaData.data, __schema: (other.data as Json).__schema };
      expect(queries(viaData)).toEqual(['{ total }']);
      expect(queries(viaRoot)).toEqual(['{ total }']);
      expect(queries(both)).toEqual(['{ total }']);
    });

    it('skips malformed entries inside types and fields', () => {
      const schema = introspection(
        [null, 42, 'x', { name: 'noType' }, field('ok', scalar('Int'))],
        [null, 42, { kind: 'OBJECT' }, { kind: 'OBJECT', name: 'Item', fields: [null, 7, { name: 'id' }] }],
      );
      expect(queries(schema)).toEqual(['{ ok }']);
    });
  });

  describe('query type', () => {
    const fields = [field('ok', scalar('Int'))];

    it('returns an empty array without a usable query type', () => {
      const cases: unknown[] = [
        introspection(fields, [], { queryType: null }),
        introspection(fields, [], { queryType: { name: 'Missing' } }),
        introspection(fields, [], { queryType: { name: '__Query' } }),
        introspection(fields, [], { queryType: 'Query' }),
        introspection(fields, [], { types: 'nope' }),
        introspection(fields, [type('Query', 'OBJECT', fields)]),
        { data: { __schema: { queryType: { name: 'Query' }, types: [type('Query', 'SCALAR', [])] } } },
        { data: { __schema: { queryType: { name: 'Query' }, types: [{ kind: 'OBJECT', name: 'Query' }] } } },
      ];
      for (const schema of cases) expect(queries(schema)).toEqual([]);
    });

    it('refuses a query type that is also the mutation or subscription type', () => {
      expect(queries(introspection(fields, [], { mutationType: { name: 'Query' } }))).toEqual([]);
      expect(queries(introspection(fields, [], { subscriptionType: { name: 'Query' } }))).toEqual([]);
    });
  });

  describe('root field eligibility', () => {
    it('emits one anonymous query per eligible field, sorted', () => {
      const schema = introspection([
        field('zebra', scalar('String')),
        field('apple', scalar('ID')),
        field('mango', scalar('Boolean')),
      ]);
      expect(queries(schema)).toEqual(['{ apple }', '{ mango }', '{ zebra }']);
    });

    it('skips fields with arguments, missing args, or deprecation', () => {
      const schema = introspection([
        field('withArg', scalar('Int'), { args: [{ name: 'n', type: scalar('Int') }] }),
        field('argsUndefined', scalar('Int'), { args: undefined }),
        field('argsNull', scalar('Int'), { args: null }),
        field('argsObject', scalar('Int'), { args: {} }),
        field('deprecated', scalar('Int'), { isDeprecated: true, deprecationReason: 'old' }),
        field('reasonOnly', scalar('Int'), { deprecationReason: 'old' }),
        field('malformedFlag', scalar('Int'), { isDeprecated: 'no' }),
        field('malformedReason', scalar('Int'), { deprecationReason: 7 }),
        field('ok', scalar('Int')),
      ]);
      expect(queries(schema)).toEqual(['{ ok }']);
    });

    it('treats absent deprecation metadata as not deprecated', () => {
      const schema = introspection([{ name: 'ok', args: [], type: scalar('Int') }]);
      expect(queries(schema)).toEqual(['{ ok }']);
    });

    it('never emits introspection, mutation, or subscription fields', () => {
      const schema = introspection(
        [field('__type', object('__Type')), field('__schema', object('__Schema')), field('ok', scalar('Int'))],
        [
          type('__Type', 'OBJECT', [field('name', scalar('String'))]),
          type('Mutation', 'OBJECT', [field('doIt', scalar('Boolean'))]),
          type('Subscription', 'OBJECT', [field('watch', scalar('Int'))]),
        ],
        { mutationType: { name: 'Mutation' }, subscriptionType: { name: 'Subscription' } },
      );
      expect(queries(schema)).toEqual(['{ ok }']);
    });

    it('drops duplicate field names', () => {
      const schema = introspection([
        field('dup', scalar('Int')),
        field('dup', scalar('String')),
        field('ok', scalar('Int')),
      ]);
      expect(queries(schema)).toEqual(['{ ok }']);
    });

    it('rejects non-ASCII or malformed identifiers', () => {
      const schema = introspection([
        field('café', scalar('Int')),
        field('has space', scalar('Int')),
        field('1abc', scalar('Int')),
        field('', scalar('Int')),
        field('with-dash', scalar('Int')),
        { ...field('x', scalar('Int')), name: 42 },
        field('_ok1', scalar('Int')),
      ]);
      expect(queries(schema)).toEqual(['{ _ok1 }']);
    });
  });

  describe('return types', () => {
    it('selects up to six built-in scalar fields of OBJECT types in schema order', () => {
      const schema = introspection(
        [field('items', list(object('Item'))), field('hero', nonNull(object('Hero')))],
        [
          type('Item', 'OBJECT', [field('id', scalar('ID')), field('name', scalar('String'))]),
          type('Hero', 'OBJECT', ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map((n) => field(n, scalar('Int')))),
        ],
      );
      expect(queries(schema)).toEqual(['{ hero { g f e d c b } }', '{ items { id name } }']);
    });

    it('accepts only built-in scalars or OBJECT types', () => {
      const schema = introspection(
        [
          field('customScalar', scalar('DateTime')),
          field('enum', enumeration('Role')),
          field('iface', { kind: 'INTERFACE', name: 'Node', ofType: null }),
          field('union', { kind: 'UNION', name: 'Result', ofType: null }),
          field('input', { kind: 'INPUT_OBJECT', name: 'Filter', ofType: null }),
          field('unresolved', object('Ghost')),
          field('empty', object('Empty')),
          field('unsafe', object('Unsafe')),
          field('ints', scalar('Int')),
          field('floats', scalar('Float')),
          field('strings', scalar('String')),
          field('bools', scalar('Boolean')),
          field('ids', scalar('ID')),
        ],
        [
          type('Empty', 'OBJECT', []),
          type('Unsafe', 'OBJECT', [
            field('nested', object('Empty')),
            field('withArg', scalar('Int'), { args: [{ name: 'x', type: scalar('Int') }] }),
            field('deprecated', scalar('Int'), { isDeprecated: true, deprecationReason: 'old' }),
            field('custom', scalar('DateTime')),
          ]),
        ],
      );
      expect(queries(schema)).toEqual(['{ bools }', '{ floats }', '{ ids }', '{ ints }', '{ strings }']);
    });

    it('drops duplicate nested field names and ambiguous types', () => {
      const schema = introspection(
        [field('item', object('Item')), field('twin', object('Twin'))],
        [
          type('Item', 'OBJECT', [field('id', scalar('ID')), field('id', scalar('String')), field('name', scalar('String'))]),
          type('Twin', 'OBJECT', [field('id', scalar('ID'))]),
          type('Twin', 'OBJECT', [field('id', scalar('ID'))]),
        ],
      );
      expect(queries(schema)).toEqual(['{ item { name } }']);
    });

    it('unwraps LIST and NON_NULL wrappers up to four levels deep', () => {
      const four = list(nonNull(list(nonNull(object('Item')))));
      const five = list(four);
      const schema = introspection(
        [
          field('a', list(object('Item'))),
          field('b', nonNull(object('Item'))),
          field('c', list(nonNull(scalar('Int')))),
          field('d', four),
          field('e', five),
          field('f', nonNull(list(nonNull(scalar('String'))))),
        ],
        [type('Item', 'OBJECT', [field('id', scalar('ID'))])],
      );
      expect(queries(schema)).toEqual(['{ a { id } }', '{ b { id } }', '{ c }', '{ d { id } }', '{ f }']);
    });

    it('rejects cyclic and invalid wrappers', () => {
      const loop: Json = { kind: 'LIST', name: null };
      loop.ofType = loop;
      const schema = introspection(
        [
          field('loop', loop),
          field('noInner', { kind: 'LIST', name: null }),
          field('innerNotTyped', list({ name: 'Item' })),
          field('unknownKind', { kind: 'MAYBE', name: null, ofType: object('Item') }),
          field('leafWithInner', { kind: 'OBJECT', name: 'Item', ofType: scalar('Int') }),
          field('ok', scalar('String')),
        ],
        [type('Item', 'OBJECT', [field('id', scalar('ID'))])],
      );
      expect(queries(schema)).toEqual(['{ ok }']);
    });
  });

  describe('output guarantees', () => {
    it('caps the result at 50 sorted queries', () => {
      const fields = Array.from({ length: 60 }, (_, i) => field(`f${i}`, scalar('Int')));
      const expected = Array.from({ length: 60 }, (_, i) => `{ f${i} }`).sort().slice(0, 50);
      const result = queries(introspection(fields));
      expect(result).toHaveLength(50);
      expect(result).toEqual(expected);
      expect(new Set(result).size).toBe(50);
    });

    it('emits only anonymous ASCII query bodies without operation keywords', () => {
      const schema = introspection(
        Array.from({ length: 8 }, (_, i) => field(`f${i}`, list(nonNull(object(`T${i}`))))),
        Array.from({ length: 8 }, (_, i) =>
          type(`T${i}`, 'OBJECT', 'abcdefgh'.split('').map((n) => field(n, nonNull(scalar('String'))))),
        ),
      );
      const result = queries(schema);
      expect(result).toHaveLength(8);
      expect(result[0]).toBe('{ f0 { a b c d e f } }');
      for (const query of result) {
        expect(query).toMatch(/^\{ [A-Za-z_][A-Za-z0-9_]*(?: \{(?: [A-Za-z_][A-Za-z0-9_]*){1,6} \})? \}$/);
        expect(query).not.toMatch(/[^\x20-\x7E]/);
        expect(query).not.toMatch(/\b(query|mutation|subscription)\b/);
      }
    });

    it('is pure: frozen input is neither mutated nor a problem', () => {
      const schema = deepFreeze(
        introspection(
          [field('items', list(object('Item'))), field('total', nonNull(scalar('Int')))],
          [type('Item', 'OBJECT', [field('id', scalar('ID'))])],
        ),
      );
      const before = JSON.stringify(schema);
      expect(queries(schema)).toEqual(['{ items { id } }', '{ total }']);
      expect(JSON.stringify(schema)).toBe(before);
    });
  });
});
