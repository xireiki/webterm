import assert from "node:assert/strict";
import test from "node:test";
import { defaultMountTarget, hasTargetConflict, normalizeMountTarget } from "../src/domain/host-mounts.ts";
import { createHostFs } from "../src/services/host-fs.ts";

class FakeWritable {
  constructor(node) {
    this.node = node;
  }

  async write({ position, data }) {
    const end = position + data.length;
    const next = new Uint8Array(Math.max(this.node.data.length, end));
    next.set(this.node.data);
    next.set(data, position);
    this.node.data = next;
    this.node.lastModified = Date.now();
  }

  async truncate(size) {
    const next = new Uint8Array(size);
    next.set(this.node.data.slice(0, size));
    this.node.data = next;
    this.node.lastModified = Date.now();
  }

  async close() {}
}

class FakeFileHandle {
  kind = "file";

  constructor(name, node, parent) {
    this.name = name;
    this.node = node;
    this.parent = parent;
  }

  async getFile() {
    return new File([this.node.data], this.name, { lastModified: this.node.lastModified });
  }

  async createWritable({ keepExistingData = false } = {}) {
    if (!keepExistingData) {
      this.node.data = new Uint8Array(0);
      this.node.lastModified = Date.now();
    }
    return new FakeWritable(this.node);
  }

  async move(destination, name = this.name) {
    if (destination.children.has(name)) {
      throw new DOMException("target exists", "InvalidModificationError");
    }
    this.parent.children.delete(this.name);
    this.name = name;
    this.parent = destination;
    destination.children.set(name, this);
  }
}

class FakeDirectoryHandle {
  kind = "directory";

  constructor(name, parent = null) {
    this.name = name;
    this.parent = parent;
    this.children = new Map();
  }

  addDir(name) {
    const dir = new FakeDirectoryHandle(name, this);
    this.children.set(name, dir);
    return dir;
  }

  addFile(name, content = "") {
    const data = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const handle = new FakeFileHandle(name, { data, lastModified: 1000 }, this);
    this.children.set(name, handle);
    return handle;
  }

  async getDirectoryHandle(name, { create = false } = {}) {
    const child = this.children.get(name);
    if (child) {
      if (child.kind !== "directory") throw new DOMException("not a directory", "TypeMismatchError");
      return child;
    }
    if (!create) throw new DOMException("missing", "NotFoundError");
    return this.addDir(name);
  }

  async getFileHandle(name, { create = false } = {}) {
    const child = this.children.get(name);
    if (child) {
      if (child.kind !== "file") throw new DOMException("not a file", "TypeMismatchError");
      return child;
    }
    if (!create) throw new DOMException("missing", "NotFoundError");
    return this.addFile(name);
  }

  async removeEntry(name, { recursive = false } = {}) {
    const child = this.children.get(name);
    if (!child) throw new DOMException("missing", "NotFoundError");
    if (child.kind === "directory" && !recursive && child.children.size) {
      throw new DOMException("not empty", "InvalidModificationError");
    }
    this.children.delete(name);
  }

  async *entries() {
    for (const entry of this.children) yield entry;
  }
}

const readWrite = { read: true, write: true, truncate: false, append: false };
const readOnly = { read: true, write: false, truncate: false, append: false };

test("normalizeMountTarget accepts absolute normalized paths only", () => {
  assert.equal(normalizeMountTarget(" /mnt//host/ "), "/mnt/host");
  assert.equal(normalizeMountTarget("/home/term/shared"), "/home/term/shared");
  assert.equal(normalizeMountTarget("/"), null);
  assert.equal(normalizeMountTarget("mnt/host"), null);
  assert.equal(normalizeMountTarget("/mnt/../etc"), null);
  assert.equal(normalizeMountTarget("/mnt/\0host"), null);
  assert.equal(normalizeMountTarget(""), null);
});

test("defaultMountTarget derives safe mount paths from folder names", () => {
  assert.equal(defaultMountTarget("Docs"), "/mnt/Docs");
  assert.equal(defaultMountTarget("a/b"), "/mnt/a_b");
  assert.equal(defaultMountTarget(""), "/mnt/host");
  assert.equal(defaultMountTarget(".."), "/mnt/host");
});

test("hasTargetConflict checks other mount entries", () => {
  const entries = [
    { id: "a", target: "/mnt/a" },
    { id: "b", target: "/mnt/b" },
  ];
  assert.equal(hasTargetConflict(entries, "a", "/mnt/a"), false);
  assert.equal(hasTargetConflict(entries, "c", "/mnt/a"), true);
  assert.equal(hasTargetConflict(entries, "c", "/mnt/c"), false);
});

test("host fs lists and reads files", async () => {
  const root = new FakeDirectoryHandle("");
  root.addFile("hello.txt", "hello world");
  const sub = root.addDir("sub");
  sub.addFile("inside.txt", "inside");
  const fs = createHostFs(root);

  assert.equal((await fs.getattr("/")).type, "dir");
  assert.equal((await fs.getattr("/hello.txt")).size, 11);
  const names = (await fs.readdir("/")).map((entry) => `${entry.type}:${entry.name}`).sort();
  assert.deepEqual(names, ["dir:sub", "file:hello.txt"]);

  const file = await fs.open("/hello.txt", readOnly);
  assert.equal(new TextDecoder().decode(await file.read(0, 5)), "hello");
  assert.equal(new TextDecoder().decode(await file.read(6, 5)), "world");
  await file.close();
});

test("host fs creates, writes, truncates, renames and removes files", async () => {
  const root = new FakeDirectoryHandle("");
  const fs = createHostFs(root);

  const created = await fs.create("/new.txt", 0o644);
  await created.write(0, new TextEncoder().encode("abcdef"));
  await created.close();
  assert.equal(new TextDecoder().decode(root.children.get("new.txt").node.data), "abcdef");

  await fs.mkdir("/dir");
  assert.equal((await fs.getattr("/dir")).type, "dir");

  await fs.setattr("/new.txt", { size: 3 });
  assert.equal(new TextDecoder().decode(root.children.get("new.txt").node.data), "abc");

  await fs.rename("/new.txt", "/dir/moved.txt");
  assert.equal(root.children.has("new.txt"), false);
  assert.equal(new TextDecoder().decode(root.children.get("dir").children.get("moved.txt").node.data), "abc");

  await fs.remove("/dir/moved.txt", false);
  await fs.remove("/dir", true);
  await assert.rejects(fs.getattr("/dir"), (err) => err.code === "ENOENT");
});

test("host fs read-only mounts reject changes", async () => {
  const root = new FakeDirectoryHandle("");
  root.addFile("hello.txt", "hello");
  const fs = createHostFs(root, { readOnly: true });

  const file = await fs.open("/hello.txt", readOnly);
  assert.equal(new TextDecoder().decode(await file.read(0, 5)), "hello");
  await file.close();
  await assert.rejects(fs.open("/hello.txt", readWrite), (err) => err.code === "EROFS");
  await assert.rejects(fs.create("/new.txt", 0o644), (err) => err.code === "EROFS");
  await assert.rejects(fs.mkdir("/dir"), (err) => err.code === "EROFS");
});
