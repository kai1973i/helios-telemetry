import type { JsonSchema } from './types'

export interface ValidationIssue {
  path: string
  message: string
}

function typeOf(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number' && Number.isInteger(value)) return 'integer'
  return typeof value
}

function matchesType(expected: string, value: unknown): boolean {
  const actual = typeOf(value)
  if (expected === 'number') return actual === 'number' || actual === 'integer'
  return expected === actual
}

/**
 * Compact JSON Schema (draft-07 subset) validator.
 * Supports: type, enum, const, minimum, maximum, minLength, maxLength, pattern,
 * required, properties, additionalProperties, items.
 */
export function validateSchema(
  schema: JsonSchema,
  value: unknown,
  path = '$',
  issues: ValidationIssue[] = [],
): ValidationIssue[] {
  if (!schema || typeof schema !== 'object') return issues

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.some((t) => matchesType(t, value))) {
      issues.push({ path, message: `must be of type ${types.join(' | ')}` })
      return issues
    }
  }

  if (schema.const !== undefined && value !== schema.const) {
    issues.push({ path, message: `must equal ${JSON.stringify(schema.const)}` })
  }

  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    issues.push({ path, message: `must be one of ${schema.enum.map((v) => JSON.stringify(v)).join(', ')}` })
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) issues.push({ path, message: 'must be a finite number' })
    if (schema.minimum !== undefined && value < schema.minimum) {
      issues.push({ path, message: `must be >= ${schema.minimum}` })
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      issues.push({ path, message: `must be <= ${schema.maximum}` })
    }
  }

  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      issues.push({ path, message: `must be at least ${schema.minLength} characters` })
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      issues.push({ path, message: `must be at most ${schema.maxLength} characters` })
    }
    if (schema.pattern !== undefined) {
      const re = new RegExp(schema.pattern)
      if (!re.test(value)) issues.push({ path, message: `must match pattern ${schema.pattern}` })
    }
  }

  if (Array.isArray(value)) {
    if (schema.items) {
      value.forEach((item, i) => validateSchema(schema.items as JsonSchema, item, `${path}[${i}]`, issues))
    }
  }

  if (typeOf(value) === 'object') {
    const obj = value as Record<string, unknown>
    const props = schema.properties ?? {}
    for (const req of schema.required ?? []) {
      if (!(req in obj) || obj[req] === undefined) {
        issues.push({ path: `${path}.${req}`, message: 'is required' })
      }
    }
    for (const [key, val] of Object.entries(obj)) {
      if (key in props) {
        validateSchema(props[key], val, `${path}.${key}`, issues)
      } else if (schema.additionalProperties === false) {
        issues.push({ path: `${path}.${key}`, message: 'is not allowed' })
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        validateSchema(schema.additionalProperties, val, `${path}.${key}`, issues)
      }
    }
  }

  return issues
}

export function defaultsFromSchema(schema: JsonSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, prop] of Object.entries(schema.properties ?? {})) {
    if (prop.default !== undefined) out[key] = prop.default
  }
  return out
}
