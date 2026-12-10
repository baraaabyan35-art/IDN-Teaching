import assert from "node:assert/strict";
import test from "node:test";
import { parseRoster, temporaryPassword, hashPassword, verifyPassword } from "../lib/student-credentials.ts";

test("imports spreadsheet CSV and rejects ambiguous or duplicated rows", () => {
  assert.deepEqual(parseRoster('\ufeffusername;nama\r\nsantri01;"Nama; Contoh"\r\n'), [
    { username: "santri01", name: "Nama; Contoh" },
  ]);
  assert.equal(parseRoster("username,nama\nSANTRI01,A\nsantri01,B"), null);
  assert.equal(parseRoster("username,nama,sandi\nsantri01,A,plaintext"), null);
  assert.equal(parseRoster('username,nama\nsantri01,"terbuka'), null);
});

test("temporary and permanent secrets are independently verifiable", async () => {
  const temporary = temporaryPassword();
  assert.notEqual(temporary.password, temporary.hash);
  assert.equal(await verifyPassword(temporary.password, temporary.hash), true);
  assert.equal(await verifyPassword("wrong", temporary.hash), false);
  const permanent = await hashPassword("frasa aman dengan spasi");
  assert.equal(await verifyPassword("frasa aman dengan spasi", permanent), true);
  assert.equal(await verifyPassword("frasa aman dengan spasi ", permanent), false);
});
