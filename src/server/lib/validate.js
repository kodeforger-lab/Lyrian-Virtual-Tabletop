// Tiny schema validator. Explicit types, size limits, unknown keys rejected.
// Usage: const out = validate(schema, input)  -> returns cleaned value or throws ApiError(validation_failed).
import { ApiError } from './http.js';

const fail = (path, message) => ({ path, message });

export const v = {
  str: (o = {}) => ({ t: 'str', min: 0, max: 200, trim: true, ...o }),
  int: (o = {}) => ({ t: 'int', min: -2147483648, max: 2147483647, ...o }),
  num: (o = {}) => ({ t: 'num', min: -1e9, max: 1e9, ...o }),
  bool: () => ({ t: 'bool' }),
  oneOf: (list) => ({ t: 'enum', list }),
  tuple: (items) => ({ t: 'tuple', items }),
  arr: (item, o = {}) => ({ t: 'arr', item, min: 0, max: 100, ...o }),
  // obj: strict by default (unknown keys rejected). partial: all keys optional.
  obj: (shape, o = {}) => ({ t: 'obj', shape, strict: true, partial: false, ...o }),
  // map of string keys -> value schema
  map: (value, o = {}) => ({ t: 'map', value, maxKeys: 60, keyMax: 60, ...o }),
  // arbitrary JSON, bounded by serialized size
  json: (o = {}) => ({ t: 'json', maxBytes: 20000, ...o }),
  iso: () => ({ t: 'iso' }),
  opt: (s) => ({ ...s, optional: true }),
  nul: (s) => ({ ...s, nullable: true }),
};

function check(schema, val, path, errs) {
  if (val === undefined) {
    if (schema.optional) return undefined;
    errs.push(fail(path, 'is required'));
    return undefined;
  }
  if (val === null) {
    if (schema.nullable) return null;
    errs.push(fail(path, 'must not be null'));
    return undefined;
  }
  switch (schema.t) {
    case 'str': {
      if (typeof val !== 'string') { errs.push(fail(path, 'must be a string')); return undefined; }
      const s = schema.trim ? val.trim() : val;
      if (s.length < schema.min) errs.push(fail(path, `must be at least ${schema.min} characters`));
      if (s.length > schema.max) errs.push(fail(path, `must be at most ${schema.max} characters`));
      if (schema.pattern && !schema.pattern.test(s)) errs.push(fail(path, schema.patternMessage || 'has an invalid format'));
      if (schema.check) { const problem = schema.check(s); if (problem) errs.push(fail(path, problem)); }
      // Control characters (other than newline/tab in long text) are never valid input.
      // eslint-disable-next-line no-control-regex
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(s)) errs.push(fail(path, 'contains control characters'));
      return s;
    }
    case 'int':
    case 'num': {
      if (typeof val !== 'number' || !Number.isFinite(val)) { errs.push(fail(path, 'must be a number')); return undefined; }
      if (schema.t === 'int' && !Number.isInteger(val)) { errs.push(fail(path, 'must be a whole number')); return undefined; }
      if (schema.orZero && val === 0) return val; // 0 means "automatic" where a field allows it
      if (val < schema.min || val > schema.max) errs.push(fail(path, `must be between ${schema.min} and ${schema.max}`));
      return val;
    }
    case 'bool':
      if (typeof val !== 'boolean') { errs.push(fail(path, 'must be true or false')); return undefined; }
      return val;
    case 'enum':
      if (!schema.list.includes(val)) { errs.push(fail(path, `must be one of: ${schema.list.join(', ')}`)); return undefined; }
      return val;
    case 'iso': {
      if (typeof val !== 'string' || Number.isNaN(Date.parse(val))) { errs.push(fail(path, 'must be an ISO date-time')); return undefined; }
      return val;
    }
    case 'arr': {
      if (!Array.isArray(val)) { errs.push(fail(path, 'must be a list')); return undefined; }
      if (val.length < schema.min || val.length > schema.max) { errs.push(fail(path, `must have ${schema.min} to ${schema.max} items`)); return undefined; }
      return val.map((x, i) => check(schema.item, x, `${path}[${i}]`, errs));
    }
    case 'tuple': {
      if (!Array.isArray(val) || val.length !== schema.items.length) { errs.push(fail(path, `must be a list of ${schema.items.length} values`)); return undefined; }
      return val.map((x, i) => check(schema.items[i], x, `${path}[${i}]`, errs));
    }
    case 'obj': {
      if (typeof val !== 'object' || Array.isArray(val)) { errs.push(fail(path, 'must be an object')); return undefined; }
      const out = {};
      if (schema.strict) for (const k of Object.keys(val)) if (!Object.hasOwn(schema.shape, k)) errs.push(fail(path ? `${path}.${k}` : k, 'is not a known field'));
      for (const [k, sub] of Object.entries(schema.shape)) {
        const s2 = schema.partial ? { ...sub, optional: true } : sub;
        const r = check(s2, val[k], path ? `${path}.${k}` : k, errs);
        if (r !== undefined) out[k] = r;
      }
      return out;
    }
    case 'map': {
      if (typeof val !== 'object' || Array.isArray(val)) { errs.push(fail(path, 'must be an object')); return undefined; }
      const keys = Object.keys(val);
      if (keys.length > schema.maxKeys) { errs.push(fail(path, `has too many entries (max ${schema.maxKeys})`)); return undefined; }
      const out = Object.create(null);
      for (const k of keys) {
        if (k.length < 1 || k.length > schema.keyMax || k === '__proto__' || (schema.keyPattern && !schema.keyPattern.test(k))) { errs.push(fail(`${path}.${k.slice(0, 20)}`, 'has an invalid key')); continue; }
        const r = check(schema.value, val[k], `${path}.${k}`, errs);
        if (r !== undefined) out[k] = r;
      }
      return { ...out };
    }
    case 'json': {
      let size = 0;
      try { size = JSON.stringify(val).length; } catch { errs.push(fail(path, 'is not valid JSON')); return undefined; }
      if (size > schema.maxBytes) { errs.push(fail(path, `is too large (max ${schema.maxBytes} bytes)`)); return undefined; }
      return val;
    }
    default:
      throw new Error('unknown schema type ' + schema.t);
  }
}

export function validate(schema, input) {
  const errs = [];
  const out = check(schema, input === undefined ? {} : input, '', errs);
  if (errs.length) throw new ApiError(400, 'validation_failed', 'Some fields are not valid.', errs.slice(0, 20).map((e) => ({ field: e.path || '(body)', message: e.message })));
  return out;
}
