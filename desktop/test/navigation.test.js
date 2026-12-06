"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resolveAppUrl, isAppUrl, isSafeExternalUrl } = require("../src/navigation");

test("environment URL overrides the default and is reduced to its origin", () => {
  assert.equal(resolveAppUrl("https://example.com/chat", "https://default.app"), "https://example.com");
  assert.equal(resolveAppUrl(undefined, "https://default.app/"), "https://default.app");
});

test("only https, or http on localhost, is accepted", () => {
  assert.equal(resolveAppUrl("http://evil.example", "https://default.app"), "https://default.app");
  assert.equal(resolveAppUrl("http://localhost:3000", "https://default.app"), "http://localhost:3000");
  assert.equal(resolveAppUrl("javascript:alert(1)", "https://default.app"), "https://default.app");
  assert.throws(() => resolveAppUrl("not a url", "file:///etc/passwd"));
});

test("only same-origin pages stay inside the app", () => {
  assert.equal(isAppUrl("https://qubit.app/x?y=1", "https://qubit.app"), true);
  assert.equal(isAppUrl("https://qubit.app.evil.com/", "https://qubit.app"), false);
  assert.equal(isAppUrl("garbage", "https://qubit.app"), false);
});

test("external links are limited to web URLs", () => {
  assert.equal(isSafeExternalUrl("https://example.com"), true);
  for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "smb://host/share", "https://u:p@example.com"]) {
    assert.equal(isSafeExternalUrl(bad), false);
  }
});
