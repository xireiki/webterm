import assert from "node:assert/strict";
import test from "node:test";
import { decodeAcl, encodeAcl } from "../src/domain/acl.ts";
import { DEFAULT_ROWS, parseConfig } from "../src/domain/keys-config.ts";
import { baseName, joinPath, parentPath, validName } from "../src/domain/paths.ts";
import { isTailscaleServer, isTailscaleState, loginURL, tailscaleServerOrigin } from "../src/services/tailscale.ts";

test("parseConfig returns default rows when extra-keys is absent", () => {
  assert.deepEqual(parseConfig("# comment\nother = value\n"), { ok: true, rows: DEFAULT_ROWS });
});

test("parseConfig parses multiline extra-keys and ignores other keys", () => {
  const text = [
    "extra-keys = [['ESC','/'],",
    "              ['TAB','CTRL']]",
    "other = ignored",
  ].join("\n");
  assert.deepEqual(parseConfig(text), {
    ok: true,
    rows: [
      ["ESC", "/"],
      ["TAB", "CTRL"],
    ],
  });
});

test("parseConfig rejects invalid keys and malformed arrays", () => {
  assert.equal(parseConfig("extra-keys = [['ESC']").ok, false);
  assert.equal(parseConfig("extra-keys = [['NOT_A_KEY']]").ok, false);
  assert.equal(parseConfig("extra-keys = []").ok, false);
});

test("encodeAcl builds valid entries and auto mask includes named users", async () => {
  const bytes = await encodeAcl(
    "user::rwx\nuser:alice:rwx\ngroup::r-x\nother::---",
    async (kind, value) => {
      assert.equal(kind, "user");
      assert.equal(value, "alice");
      return 1000;
    },
  );
  assert.ok(bytes);
  const decoded = decodeAcl(bytes);
  assert.deepEqual(decoded, ["user::rwx", "user:1000:rwx", "group::r-x", "mask::rwx", "other::---"]);
});

test("encodeAcl rejects incomplete ACLs and invalid lines", async () => {
  await assert.rejects(() => encodeAcl("user::rwx\nother::r--", async () => 1), /group::/);
  await assert.rejects(() => encodeAcl("user::rwx\nbad", async () => 1), /无效 ACL 行/);
});

test("acl decode returns empty for missing attribute", () => {
  assert.deepEqual(decodeAcl(null), []);
  assert.deepEqual(decodeAcl(new Uint8Array()), []);
});

test("path helpers handle root and nested paths", () => {
  assert.equal(joinPath("/", "home"), "/home");
  assert.equal(joinPath("/home", "term"), "/home/term");
  assert.equal(parentPath("/home/term"), "/home");
  assert.equal(parentPath("/home"), "/");
  assert.equal(parentPath("/"), "/");
  assert.equal(baseName("/home/term"), "term");
  assert.equal(baseName("/"), "/");
});

test("validName rejects path separators and dot names", () => {
  assert.equal(validName("file.txt"), true);
  assert.equal(validName("."), false);
  assert.equal(validName(".."), false);
  assert.equal(validName("a/b"), false);
  assert.equal(validName(""), false);
  assert.equal(validName("a\0b"), false);
});

test("tailscale server origin normalizes default and custom servers", () => {
  assert.equal(tailscaleServerOrigin(""), "");
  assert.equal(tailscaleServerOrigin("  "), "");
  assert.equal(tailscaleServerOrigin("https://headscale.example/api/"), "https://headscale.example");
  assert.equal(tailscaleServerOrigin("http://localhost:8080"), "http://localhost:8080");
});

test("tailscale server and login URL validation only accepts http(s)", () => {
  assert.equal(isTailscaleServer(""), true);
  assert.equal(isTailscaleServer("https://headscale.example"), true);
  assert.equal(isTailscaleServer("javascript:alert(1)"), false);
  assert.equal(isTailscaleServer("not a url"), false);
  assert.equal(loginURL("https://login.tailscale.com/a/abc"), "https://login.tailscale.com/a/abc");
  assert.equal(loginURL("javascript:alert(1)"), null);
  assert.equal(loginURL("not a url"), null);
});

test("tailscale state requires valid private keys", () => {
  const key = `privkey:${"a".repeat(64)}`;
  assert.equal(isTailscaleState({ machineKey: key, nodeKey: key, discoKey: key }), true);
  assert.equal(isTailscaleState({ machineKey: "bad", nodeKey: key, discoKey: key }), false);
  assert.equal(isTailscaleState({ machineKey: key, nodeKey: key, discoKey: key, oldNodeKey: "bad" }), false);
  assert.equal(isTailscaleState(null), false);
});
