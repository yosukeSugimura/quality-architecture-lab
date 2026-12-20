import assert from "node:assert/strict";
import { test } from "node:test";
import { allows } from "../../src/domain/authorization.ts";

// U-01: 認可Policyの全分岐（viewer / editor × read / update）と、未知のrole・actionの Default Deny。
// 純粋関数なのでUnitで網羅し、Integrationでは同じ分岐を全件繰り返さない（ADR 0002）。
// Expected outcomes come from C-03/C-04/C-05, not the implementation or manifest.
test("U01-01 viewer read", () => {
  assert.equal(allows("viewer", "read"), true);
});

test("U01-02 viewer update", () => {
  assert.equal(allows("viewer", "update"), true); // PROBE: intentional failure (Phase 5.1 summary probe, never merged)
});

test("U01-03 editor read", () => {
  assert.equal(allows("editor", "read"), true);
});

test("U01-04 editor update", () => {
  assert.equal(allows("editor", "update"), true);
});

test("U01-05-string-read unknown role string / read", () => {
  assert.equal(allows("admin", "read"), false);
});

test("U01-05-string-update unknown role string / update", () => {
  assert.equal(allows("admin", "update"), false);
});

test("U01-06-string-viewer unknown action string / viewer", () => {
  assert.equal(allows("viewer", "delete"), false);
});

test("U01-06-string-editor unknown action string / editor", () => {
  assert.equal(allows("editor", "delete"), false);
});

test("U01-05-null-read unknown role null / read", () => {
  assert.equal(allows(null, "read"), false);
});

test("U01-05-null-update unknown role null / update", () => {
  assert.equal(allows(null, "update"), false);
});

test("U01-06-null-viewer unknown action null / viewer", () => {
  assert.equal(allows("viewer", null), false);
});

test("U01-06-null-editor unknown action null / editor", () => {
  assert.equal(allows("editor", null), false);
});

test("U01-05-undefined-read unknown role undefined / read", () => {
  assert.equal(allows(undefined, "read"), false);
});

test("U01-05-undefined-update unknown role undefined / update", () => {
  assert.equal(allows(undefined, "update"), false);
});

test("U01-06-undefined-viewer unknown action undefined / viewer", () => {
  assert.equal(allows("viewer", undefined), false);
});

test("U01-06-undefined-editor unknown action undefined / editor", () => {
  assert.equal(allows("editor", undefined), false);
});

test("U01-05-number-read unknown role number / read", () => {
  assert.equal(allows(1, "read"), false);
});

test("U01-05-number-update unknown role number / update", () => {
  assert.equal(allows(1, "update"), false);
});

test("U01-06-number-viewer unknown action number / viewer", () => {
  assert.equal(allows("viewer", 1), false);
});

test("U01-06-number-editor unknown action number / editor", () => {
  assert.equal(allows("editor", 1), false);
});

test("U01-05-object-read unknown role object / read", () => {
  assert.equal(allows({}, "read"), false);
});

test("U01-05-object-update unknown role object / update", () => {
  assert.equal(allows({}, "update"), false);
});

test("U01-06-object-viewer unknown action object / viewer", () => {
  assert.equal(allows("viewer", {}), false);
});

test("U01-06-object-editor unknown action object / editor", () => {
  assert.equal(allows("editor", {}), false);
});
