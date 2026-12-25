// queries.ts
/**
 * Builds safe, anonymous GraphQL query bodies from a local introspection result.
 *
 * The input is introspection JSON exposing `data.__schema` (or a bare root
 * `__schema`). One query is emitted per root field of the query type that has
 * no arguments, is not deprecated, and returns either a built-in scalar or an
 * OBJECT type whose argument-free, non-deprecated built-in scalar fields are
 * selected (at most six). Results are sorted and capped at 50. The input is
 * never mutated and no I/O of any kind happens here.
 */

const NAME_PATTERN = /^[_A-Za-z][_0-9A-Za-z]*$/;
const BUILT_IN_SCALARS = new Set(['Int', 'Float', 'String', 'Boolean', 'ID']);
const MAX_WRAPPER_DEPTH = 4;
const MAX_SELECTION_FIELDS = 6;
const MAX_QUERIES = 50;

type Obj = Record<string, unknown>;

interface LeafType {
  readonly kind: 'SCALAR' | 'OBJECT';
  readonly name: string;
}

interface EligibleField {
  readonly name: string;
  readonly leaf: LeafType;
}

interface TypeEntry {
  readonly kind: unknown;
  readonly fields: unknown;
}

/** `null` marks a name that occurs more than once and is therefore ambiguous. */
type TypeIndex = Map<string, TypeEntry | null>;

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGraphQLName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 48 && NAME_PATTERN.test(value);
}

/** GraphQL names only; double-underscore (introspection) names are rejected. */
function isUserName(value: unknown): value is string {
  return isGraphQLName(value) && !value.startsWith('__');
}

/** Deprecated fields, or fields whose deprecation metadata is malformed. */
function isDeprecatedOrMalformed(field: Obj): boolean {
  const flag = field.isDeprecated;
  const reason = field.deprecationReason;
  if (flag !== undefined && typeof flag !== 'boolean') return true;
  if (reason !== undefined && reason !== null && typeof reason !== 'string') return true;
  return flag === true || typeof reason === 'string';
}

/**
 * Peels LIST / NON_NULL wrappers off a type, refusing cycles, more than four
 * wrappers, invalid wrappers, and anything but a user-facing SCALAR or OBJECT.
 */
function unwrapType(type: unknown): LeafType | null {
  let current: unknown = type;
  const seen = new Set<Obj>();
  while (isObj(current) && (current.kind === 'LIST' || current.kind === 'NON_NULL')) {
    if (seen.has(current) || seen.size >= MAX_WRAPPER_DEPTH) return null;
    if (current.name != null || (current.kind === 'NON_NULL' && isObj(current.ofType) && current.ofType.kind === 'NON_NULL')) return null;
    seen.add(current);
    current = current.ofType;
  }
  if (!isObj(current) || current.ofType != null) return null;
  const kind = current.kind;
  const name = current.name;
  if (!isUserName(name)) return null;
  if (kind === 'SCALAR') return { kind: 'SCALAR', name };
  if (kind === 'OBJECT') return { kind: 'OBJECT', name };
  return null;
}

function indexTypes(types: unknown): TypeIndex {
  const index: TypeIndex = new Map();
  if (!Array.isArray(types)) return index;
  for (const candidate of types) {
    if (!isObj(candidate)) continue;
    const name = candidate.name;
    if (!isGraphQLName(name)) continue;
    index.set(name, index.has(name) ? null : { kind: candidate.kind, fields: candidate.fields });
  }
  return index;
}

/** Fields that are unique, user-facing, argument-free, not deprecated, and have a usable type. */
function eligibleFields(fields: unknown): EligibleField[] {
  if (!Array.isArray(fields)) return [];
  const occurrences = new Map<string, number>();
  for (const candidate of fields) {
    if (!isObj(candidate)) continue;
    const name = candidate.name;
    if (typeof name === 'string') occurrences.set(name, (occurrences.get(name) ?? 0) + 1);
  }
  const eligible: EligibleField[] = [];
  for (const candidate of fields) {
    if (!isObj(candidate)) continue;
    const name = candidate.name;
    if (!isUserName(name) || occurrences.get(name) !== 1) continue;
    if (!Array.isArray(candidate.args) || candidate.args.length !== 0) continue;
    if (isDeprecatedOrMalformed(candidate)) continue;
    const leaf = unwrapType(candidate.type);
    if (leaf) eligible.push({ name, leaf });
  }
  return eligible;
}

/** Up to six built-in scalar fields of an OBJECT type (schema order), or null when none qualify. */
function scalarSelection(typeName: string, index: TypeIndex): string | null {
  const entry = index.get(typeName);
  if (!entry || entry.kind !== 'OBJECT') return null;
  const names: string[] = [];
  for (const { name, leaf } of eligibleFields(entry.fields)) {
    if (leaf.kind === 'SCALAR' && BUILT_IN_SCALARS.has(leaf.name)) {
      names.push(name);
      if (names.length >= MAX_SELECTION_FIELDS) break;
    }
  }
  return names.length > 0 ? names.join(' ') : null;
}

export function queries(schema: unknown): string[] {
  if (!isObj(schema) || schema.errors) return [];
  const nested = isObj(schema.data) ? schema.data.__schema : undefined;
  const rootSchema = isObj(nested) ? nested : schema.__schema;
  if (!isObj(rootSchema)) return [];
  const queryType = rootSchema.queryType;
  if (!isObj(queryType)) return [];
  const queryName = queryType.name;
  if (!isUserName(queryName)) return [];
  // The query type must not double as the mutation or subscription type.
  for (const key of ['mutationType', 'subscriptionType'] as const) {
    const other = rootSchema[key];
    if (isObj(other) && other.name === queryName) return [];
  }
  const index = indexTypes(rootSchema.types);
  const queryEntry = index.get(queryName);
  if (!queryEntry || queryEntry.kind !== 'OBJECT') return [];

  const cache = new Map<string,string | null>();
  const result: string[] = [];
  for (const { name, leaf } of eligibleFields(queryEntry.fields)) {
    if (leaf.kind === 'SCALAR') {
      if (BUILT_IN_SCALARS.has(leaf.name)) result.push(`{ ${name} }`);
      continue;
    }
    if (!cache.has(leaf.name)) cache.set(leaf.name, scalarSelection(leaf.name, index));
    const selection = cache.get(leaf.name);
    if (selection) result.push(`{ ${name} { ${selection} } }`);
  }
  return result.sort().slice(0, MAX_QUERIES);
}
