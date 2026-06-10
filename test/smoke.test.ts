import { test, expect } from "bun:test";
test("bun:sqlite works on this machine", () => {
  const { Database } = require("bun:sqlite");
  const db = new Database(":memory:");
  db.run("CREATE TABLE t(x)"); db.run("INSERT INTO t VALUES (1)");
  expect(db.query("SELECT x FROM t").get()).toEqual({ x: 1 });
});
