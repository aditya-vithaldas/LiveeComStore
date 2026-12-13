import type { JsonSchema } from "./json-schema";

/**
 * Validates tool arguments against the JsonSchema subset we declare to the
 * model. Models occasionally send wrong types, unknown keys or out-of-range
 * values; the gateway rejects those with a message the model can act on.
 * Returns a list of problems; empty means valid.
 */
/** Hard caps regardless of schema, so a huge payload can't tie up the validator. */
const MAX_ARRAY_ITEMS = 100;
const MAX_OBJECT_KEYS = 50;
const MAX_STRING_LENGTH = 2000;

export function validate(value: unknown, schema: JsonSchema, path = "args"): string[] {
  const errors: string[] = [];

  if (schema.enum && !schema.enum.includes(value as string | number)) {
    errors.push(`${path} must be one of ${schema.enum.join(", ")}`);
    return errors;
  }

  switch (schema.type) {
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        errors.push(`${path} must be an object`);
        return errors;
      }
      const record = value as Record<string, unknown>;
      if (Object.keys(record).length > MAX_OBJECT_KEYS) {
        errors.push(`${path} has too many fields`);
        return errors;
      }
      for (const key of schema.required ?? []) {
        if (record[key] === undefined) errors.push(`${path}.${key} is required`);
      }
      for (const [key, child] of Object.entries(record)) {
        const childSchema =
          schema.properties && Object.hasOwn(schema.properties, key)
            ? schema.properties[key]
            : undefined;
        if (!childSchema) {
          if (schema.additionalProperties === false) {
            errors.push(`${path}.${key} is not allowed`);
          }
          continue;
        }
        if (child !== undefined) errors.push(...validate(child, childSchema, `${path}.${key}`));
      }
      break;
    }
    case "array": {
      if (!Array.isArray(value)) {
        errors.push(`${path} must be an array`);
        return errors;
      }
      const maxItems = Math.min(schema.maxItems ?? MAX_ARRAY_ITEMS, MAX_ARRAY_ITEMS);
      if (value.length > maxItems) {
        errors.push(`${path} must have at most ${maxItems} entries`);
        return errors;
      }
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        errors.push(`${path} must have at least ${schema.minItems} entries`);
        return errors;
      }
      if (schema.items) {
        value.forEach((entry, index) => {
          errors.push(...validate(entry, schema.items!, `${path}[${index}]`));
        });
      }
      break;
    }
    case "string": {
      if (typeof value !== "string") {
        errors.push(`${path} must be a string`);
      } else {
        const maxLength = Math.min(schema.maxLength ?? MAX_STRING_LENGTH, MAX_STRING_LENGTH);
        if (value.length > maxLength) {
          errors.push(`${path} must be at most ${maxLength} characters`);
        }
      }
      break;
    }
    case "number":
    case "integer": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        errors.push(`${path} must be a number`);
        break;
      }
      if (schema.type === "integer" && !Number.isInteger(value)) {
        errors.push(`${path} must be a whole number`);
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        errors.push(`${path} must be at least ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        errors.push(`${path} must be at most ${schema.maximum}`);
      }
      break;
    }
    case "boolean": {
      if (typeof value !== "boolean") errors.push(`${path} must be true or false`);
      break;
    }
  }

  return errors;
}
