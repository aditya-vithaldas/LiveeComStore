import type { JsonSchema } from "./json-schema";

/**
 * Validates tool arguments against the JsonSchema subset we declare to the
 * model. Models occasionally send wrong types, unknown keys or out-of-range
 * values; the gateway rejects those with a message the model can act on.
 * Returns a list of problems; empty means valid.
 */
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
      for (const key of schema.required ?? []) {
        if (record[key] === undefined) errors.push(`${path}.${key} is required`);
      }
      for (const [key, child] of Object.entries(record)) {
        const childSchema = schema.properties?.[key];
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
      } else if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        errors.push(`${path} must be at most ${schema.maxLength} characters`);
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
