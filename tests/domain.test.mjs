import assert from "node:assert/strict";
import test from "node:test";
import { decodeAcl, encodeAcl } from "../src/domain/acl.ts";
import { DEFAULT_ROWS, parseConfig } from "../src/domain/keys-config.ts";
import { baseName, joinPath, parentPath, validName } from "../src/domain/paths.ts";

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
