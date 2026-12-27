import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatUtcDateTime,
  generateClientRequestId,
  parseEventNotes,
  SLA_HOURS,
} from "../src/lib/format.js";
import { matchRoute } from "../src/lib/router.js";
import { ApiError, apiRequest } from "../src/lib/api.js";

describe("frontend format helpers", () => {
  it("defines exact assessment SLA hours", () => {
    assert.deepEqual(SLA_HOURS, { URGENT: 4, NORMAL: 24, LOW: 72 });
  });

  it("formats ISO timestamps consistently in UTC", () => {
    assert.equal(formatUtcDateTime("2026-12-27T08:05:00.000Z"), "2026-12-27 08:05 UTC");
    assert.equal(formatUtcDateTime(null), "—");
    assert.equal(formatUtcDateTime("not-a-date"), "—");
  });

  it("generates unique client request IDs", () => {
    const a = generateClientRequestId();
    const b = generateClientRequestId();
    assert.ok(a && b);
    assert.notEqual(a, b);
  });

  it("parses structured JSON event notes and preserves plain strings", () => {
    assert.deepEqual(
      parseEventNotes('{"title":{"before":"Old","after":"New"}}'),
      { title: { before: "Old", after: "New" } },
    );
    assert.equal(parseEventNotes("Request created"), "Request created");
    assert.equal(parseEventNotes(null), null);
  });
});

describe("frontend route matcher", () => {
  it("matches parameterized routes and decodes segments", () => {
    assert.deepEqual(matchRoute("/requests/:id", "/requests/42"), { id: "42" });
    assert.deepEqual(matchRoute("/customers/:id", "/customers/12"), { id: "12" });
    assert.equal(matchRoute("/customers/:id", "/customers/new/extra"), null);
    assert.equal(matchRoute("/requests/:id", "/customers/42"), null);
  });
});

describe("frontend API client", () => {
  it("attaches JWT header and preserves duplicate metadata on 409 errors", async () => {
    const originalFetch = globalThis.fetch;
    let capturedHeaders = null;

    globalThis.fetch = async (_url, init) => {
      capturedHeaders = init.headers;
      return new Response(
        JSON.stringify({
          success: false,
          message: "Possible duplicate contacts found",
          duplicates: [{ contact_type: "EMAIL", contact_value: "a@b.com" }],
        }),
        {
          status: 409,
          headers: { "content-type": "application/json" },
        },
      );
    };

    try {
      await assert.rejects(
        () => apiRequest("/api/customers", { method: "POST", body: {}, token: "jwt-123" }),
        (err) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 409);
          assert.equal(err.duplicates.length, 1);
          assert.equal(capturedHeaders.Authorization, "Bearer jwt-123");
          return true;
        },
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
