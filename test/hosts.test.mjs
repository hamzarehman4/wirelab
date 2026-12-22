/** Host check: only this computer, or names in ALLOWED_HOSTS, may reach the Lab (DNS rebinding). */
import assert from "node:assert/strict";
import test from "node:test";

import { extraHosts, hostName, isAllowedHost } from "../lib/hosts.js";

test("hosts: this computer is allowed, with or without a port", () => {
  for (const h of ["localhost", "localhost:3000", "LocalHost:3000", "127.0.0.1:3000", "[::1]:3000", "[::1]", "wirelab.localhost:3000"]) {
    assert.equal(isAllowedHost(h, []), true, h);
  }
});

test("hosts: other names are refused, including ones that point at 127.0.0.1", () => {
  for (const h of ["evil.test:3000", "evil.test", "127.0.0.1.evil.test", "localhost.evil.test", "", null, undefined, "0.0.0.0:3000"]) {
    assert.equal(isAllowedHost(h, []), false, String(h));
  }
});

test("hosts: ALLOWED_HOSTS adds names, ignoring ports, case and spaces", () => {
  const extra = extraHosts(" Lab.Local:3000 , 192.168.1.20,, ");
  assert.deepEqual(extra, ["lab.local", "192.168.1.20"]);
  assert.equal(isAllowedHost("lab.local:3000", extra), true);
  assert.equal(isAllowedHost("192.168.1.20:3000", extra), true);
  assert.equal(isAllowedHost("other.local:3000", extra), false);
});

test("hosts: hostName strips the port and keeps IPv6 brackets", () => {
  assert.equal(hostName("Example.COM:8080"), "example.com");
  assert.equal(hostName("[::1]:3000"), "[::1]");
  assert.equal(hostName(""), "");
});
