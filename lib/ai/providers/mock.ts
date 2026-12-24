import { createHash } from "crypto";
import { z } from "zod";
import type { AiProvider, StructuredCallParams, StructuredCallResult } from "./types";

/**
 * Deterministic provider used by every automated test and the evaluation
 * harness (docs/AI_EVALUATION.md) — never calls a network. Given the same
 * (schemaName, instructions, input) it always returns the same
 * schema-valid value, synthesized generically from the Zod schema's JSON
 * Schema shape (zod v4's `z.toJSONSchema`), not from a hand-written fixture
 * per agent. "Never present mock-provider quality metrics as real LLM
 * benchmark results" (Phase 4 item 12) — this provider exists for
 * correctness/plumbing tests, not for judging real model quality.
 */
export class MockProvider implements AiProvider {
  readonly name = "mock" as const;

  async generateStructured<S extends z.ZodTypeAny>(params: StructuredCallParams<S>): Promise<StructuredCallResult<z.infer<S>>> {
    if (params.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const jsonSchema = z.toJSONSchema(params.schema, { target: "draft-2020-12" }) as JsonSchemaNode;
    const rng = new Rng(seedFrom(`${params.schemaName}::${params.instructions}::${params.input}`));
    const synthesized = synth(jsonSchema, rng, params.schemaName);
    const data = params.schema.parse(synthesized);
    return {
      data,
      inputTokens: Math.ceil((params.instructions.length + params.input.length) / 4),
      outputTokens: Math.ceil(JSON.stringify(data).length / 4),
    };
  }

  async healthCheck() {
    return { healthy: true, detail: "mock provider — always healthy" };
  }
}

function seedFrom(s: string): number {
  const digest = createHash("sha256").update(s).digest();
  return digest.readUInt32BE(0) || 1;
}

class Rng {
  constructor(private state: number) {}
  next(): number {
    let x = this.state;
    x ^= x << 13;
    x |= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x |= 0;
    this.state = x;
    return (x >>> 0) / 0xffffffff;
  }
  int(min: number, max: number): number {
    if (max <= min) return min;
    return min + Math.floor(this.next() * (max - min + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[this.int(0, arr.length - 1)];
  }
  bool(): boolean {
    return this.next() > 0.5;
  }
}

const WORDS = [
  "experience",
  "team",
  "product",
  "system",
  "customer",
  "design",
  "delivery",
  "platform",
  "service",
  "architecture",
  "analysis",
  "growth",
  "strategy",
  "collaboration",
  "ownership",
];

type JsonSchemaNode = {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  items?: JsonSchemaNode;
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  anyOf?: JsonSchemaNode[];
};

function synth(schema: JsonSchemaNode, rng: Rng, path: string): unknown {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return rng.pick(schema.enum);
  if (schema.anyOf?.length) return synth(rng.pick(schema.anyOf), rng, path);

  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== "null") : schema.type;
  switch (type) {
    case "string": {
      const n = rng.int(2, 5);
      const words = Array.from({ length: n }, () => rng.pick(WORDS));
      return `${words.join(" ")} (${path})`.slice(0, schema.maxLength ?? 200);
    }
    case "integer": {
      const min = schema.minimum ?? 0;
      const max = schema.maximum ?? 100;
      return rng.int(min, max);
    }
    case "number": {
      const min = schema.minimum ?? 0;
      const max = schema.maximum ?? 1;
      return Number((min + rng.next() * (max - min)).toFixed(2));
    }
    case "boolean":
      return rng.bool();
    case "array": {
      const n = rng.int(Math.max(1, schema.minItems ?? 1), Math.max(schema.minItems ?? 1, Math.min(schema.maxItems ?? 2, 2)));
      return Array.from({ length: n }, (_, i) => synth(schema.items ?? { type: "string" }, rng, `${path}[${i}]`));
    }
    case "object":
    default: {
      const props = schema.properties ?? {};
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(props)) out[key] = synth(props[key], rng, `${path}.${key}`);
      return out;
    }
  }
}
