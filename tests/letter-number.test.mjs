import assert from "node:assert/strict";
import { test } from "node:test";
import { formatLetterNumber } from "../lib/letter-number.ts";

test("formats the sequence and Jakarta approval month without resetting or truncating", () => {
  assert.equal(formatLetterNumber(1, "2026-06-30T17:00:00Z"), "001/SMKIDN/VII/2026");
  assert.equal(formatLetterNumber(2, "2026-07-15T00:00:00Z"), "002/SMKIDN/VII/2026");
  assert.equal(formatLetterNumber(999, "2026-12-31T16:59:59Z"), "999/SMKIDN/XII/2026");
  assert.equal(formatLetterNumber(1000, "2026-12-31T17:00:00Z"), "1000/SMKIDN/I/2027");
  assert.equal(formatLetterNumber(null, "2026-07-01T00:00:00Z"), null);
  assert.equal(formatLetterNumber(1, null), null);
});
