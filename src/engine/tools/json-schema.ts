/**
 * The subset of JSON Schema used for tool arguments and item attributes.
 * Kept deliberately small so it can be validated without a dependency and
 * passed straight to Gemini as `parametersJsonSchema`.
 */
export type JsonSchema = {
  type?: "object" | "string" | "number" | "integer" | "boolean" | "array";
  description?: string;
  enum?: readonly (string | number)[];
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
};
