import raw from './tools.json';

type Schema = {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  items?: Schema;
  anyOf?: Schema[];
  properties?: Record<string, Schema>;
  required?: string[];
  default?: unknown;
};

export type ToolDoc = {
  name: string;
  group: string;
  description: string;
  write: boolean;
  price: string | null;
  input: Schema;
};

export const TOOLS = raw as unknown as ToolDoc[];
export const GROUPS = ['Setup', 'Read', 'Diagnose', 'Act', 'Measure'] as const;

const typeOf = (s: Schema): string => {
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (s.anyOf) return s.anyOf.map(typeOf).join(' | ');
  if (s.type === 'array') return `${s.items ? typeOf(s.items) : 'any'}[]`;
  return [s.type ?? 'any'].flat().join(' | ');
};

type Param = { name: string; type: string; required: boolean; default: string; description: string };

const flatten = (schema: Schema, prefix = '', parentRequired = true): Param[] =>
  Object.entries(schema.properties ?? {}).flatMap(([key, s]) => {
    const name = prefix + key;
    const required = parentRequired && (schema.required?.includes(key) ?? false);
    const row = {
      name,
      type: s.properties ? 'object' : typeOf(s),
      required,
      default: s.default === undefined ? '' : JSON.stringify(s.default),
      description: s.description ?? '',
    };
    return [row, ...(s.properties ? flatten(s, `${name}.`, required) : [])];
  });

export const params = (t: ToolDoc) => flatten(t.input);

const sample = (s: Schema): unknown => {
  if (s.default !== undefined) return s.default;
  if (s.enum) return s.enum[0];
  if (s.anyOf?.[0]) return sample(s.anyOf[0]);
  if (s.properties) return example(s);
  if (s.type === 'array') return s.items ? [sample(s.items)] : [];
  if (s.type === 'number' || s.type === 'integer') return 1;
  if (s.type === 'boolean') return true;
  return '…';
};

export const example = (schema: Schema) =>
  Object.fromEntries(
    Object.entries(schema.properties ?? {})
      .filter(([key]) => schema.required?.includes(key))
      .map(([key, s]) => [key, sample(s)]),
  );
