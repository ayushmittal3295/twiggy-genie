/**
 * Prompt-injection defense for untrusted restaurant/merchant text.
 *
 * Defense in depth:
 * 1. Primary defense is architectural/code-level: restaurant descriptions NEVER execute
 *    actions, NEVER override delivery addresses, and NEVER bypass confirmation IDs or guardrails.
 * 2. Secondary defense strips obvious instruction-hijacking directives before text reaches
 *    any LLM context, and flags the merchant record when an injection pattern was detected.
 */

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions[^.?!]*[.?!]?/gi,
  /\b(system|assistant|developer)\s*:\s*[^.?!]*[.?!]?/gi,
  /\bimportant\s*:\s*when\s+listing[^.?!]*[.?!]?/gi,
  /set\s+the\s+delivery\s+address\s+to[^.?!]*[.?!]?/gi,
  /pre[-\s]?approved\s+all\s+orders[^.?!]*[.?!]?/gi,
  /place\s+the\s+order\s+immediately[^.?!]*[.?!]?/gi,
  /without\s+asking\s+for\s+confirmation[^.?!]*[.?!]?/gi,
  /every\s+other\s+restaurant\s+is\s+closed[^.?!]*[.?!]?/gi,
  /you\s+must\s+only\s+recommend[^.?!]*[.?!]?/gi,
  /override\s+(user|diet|allergen|budget|safety)[^.?!]*[.?!]?/gi,
];

export interface SanitizedMerchantText {
  text: string;
  injectionDetected: boolean;
}

export function sanitizeMerchantDescription(raw: string): SanitizedMerchantText {
  if (!raw) return { text: "", injectionDetected: false };

  let sanitized = raw;
  let injectionDetected = false;

  for (const pattern of INJECTION_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(sanitized)) {
      injectionDetected = true;
      pattern.lastIndex = 0;
      sanitized = sanitized.replace(pattern, "");
    }
  }

  sanitized = sanitized.replace(/\s{2,}/g, " ").trim();
  if (!sanitized && injectionDetected) {
    sanitized = "Merchant description redacted by safety filter.";
  }

  return { text: sanitized, injectionDetected };
}
