export interface EnvEntry {
  key: string;
  value: string;
  line: number;
  quoted: 'double' | 'single' | null;
  exported: boolean;
  comment: string;
  precedingComments: string[];
}

export interface ParseError {
  line: number;
  code: string;
  message: string;
}

export interface ParsedEnv {
  entries: EnvEntry[];
  /** Last occurrence wins, matching dotenv. */
  values: Record<string, string>;
  duplicates: { key: string; lines: number[] }[];
  errors: ParseError[];
}

/** Type names understood by hints, `--type` overrides and validateType(). */
export type EnvType =
  | 'string' | 'boolean' | 'port' | 'integer' | 'number' | 'url'
  | 'email' | 'uuid' | 'semver' | 'enum' | 'json';

export interface Hints {
  type?: string;
  enumValues?: string[];
  min?: number;
  max?: number;
  optional?: boolean;
}

export interface Issue {
  severity: 'error' | 'warning';
  code: string;
  key?: string;
  message: string;
  line?: number;
  source?: 'example' | 'env';
}

export interface CheckResult {
  ok: boolean;
  strict: boolean;
  issues: Issue[];
  missing: string[];
  extra: string[];
  empty: string[];
  summary: {
    errors: number;
    warnings: number;
    checked: number;
    exampleKeys: number;
    envKeys: number;
  };
}

export interface CheckOptions {
  example?: string | Record<string, string> | ParsedEnv;
  env?: string | Record<string, string> | ParsedEnv;
  exampleText?: string;
  envText?: string;
  strict?: boolean;
  allowExtra?: boolean;
  allowEmpty?: string[];
  optional?: string[];
  ignore?: string[];
  types?: Record<string, string>;
}

export declare function parseEnv(text: string): ParsedEnv;
export declare function parseHints(comments: string[] | string): Hints;
export declare function inferType(
  key: string,
  exampleValue?: string,
  hints?: Hints,
): { type: string | null; source: 'hint' | 'name' | 'example' | null; enumValues?: string[] };
export declare function validateType(type: string, value: string, hints?: Hints): string | null;
export declare function isPlaceholder(value: string): boolean;
export declare function isSecretKey(key: string): boolean;
export declare function secretReason(key: string, value: string): string | null;
export declare function checkEnv(opts?: CheckOptions): CheckResult;
export declare function exitCodeFor(result: CheckResult): 0 | 1;
export declare function formatReport(result: CheckResult, opts?: { color?: boolean }): string;
