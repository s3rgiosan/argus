import { test } from "node:test";
import assert from "node:assert/strict";
import { shouldFetch, takeLock, holdsLock, lockNeedsRenewal, releasedLock, lockOfBuild, ownerId, buildOf, buildTime, BUILD, LOCK_MS } from "../lib/sync.js";

const now = 1_000_000;
const base = { now, intervalMs: 300_000, owner: "a", force: false, lock: null };

test("fresh data is not fetched, stale data is", () => {
  assert.equal(shouldFetch({ ...base, fetchedAt: now - 10_000 }), false);
  assert.equal(shouldFetch({ ...base, fetchedAt: now - 300_000 }), true);
  assert.equal(shouldFetch({ ...base, fetchedAt: undefined }), true);
});

test("force fetches fresh data", () => {
  assert.equal(shouldFetch({ ...base, fetchedAt: now, force: true }), true);
});

test("another copy's live lock blocks, even with force", () => {
  const lock = { owner: "b", until: now + 1 };
  assert.equal(shouldFetch({ ...base, fetchedAt: 0, lock }), false);
  assert.equal(shouldFetch({ ...base, fetchedAt: 0, lock, force: true }), false);
});

test("an expired lock or one's own lock does not block", () => {
  assert.equal(shouldFetch({ ...base, fetchedAt: 0, lock: { owner: "b", until: now } }), true);
  assert.equal(shouldFetch({ ...base, fetchedAt: 0, lock: { owner: "a", until: now + 5 } }), true);
});

test("takeLock and holdsLock", () => {
  const lock = takeLock("a", now);
  assert.deepEqual(lock, { owner: "a", until: now + LOCK_MS });
  assert.equal(holdsLock(lock, "a", now), true);
  assert.equal(holdsLock(lock, "b", now), false);
  assert.equal(holdsLock(lock, "a", now + LOCK_MS), false);
  assert.equal(holdsLock(null, "a", now), false);
});

test("lockNeedsRenewal writes only in the second half of the lock", () => {
  const now = 1_000_000;
  assert.equal(lockNeedsRenewal({ owner: "a", until: now + LOCK_MS }, "a", now), false);
  assert.equal(lockNeedsRenewal({ owner: "a", until: now + LOCK_MS / 2 }, "a", now), false);
  assert.equal(lockNeedsRenewal({ owner: "a", until: now + LOCK_MS / 2 - 1 }, "a", now), true);
  assert.equal(lockNeedsRenewal({ owner: "b", until: now + 1 }, "a", now), false);
  assert.equal(lockNeedsRenewal({ owner: "a", until: now - 1 }, "a", now), false);
  assert.equal(lockNeedsRenewal(null, "a", now), false);
  assert.equal(lockNeedsRenewal({ owner: "a", until: now + 10 }, "a", now, 30), true);
});

test("releasedLock keeps the owner and ends the lock", () => {
  const lock = releasedLock("a");
  assert.deepEqual(lock, { owner: "a", until: 0 });
  assert.equal(holdsLock(lock, "a", 1), false);
  assert.equal(shouldFetch({ now: 1, fetchedAt: 0, lock, intervalMs: 0, owner: "b" }), true);
});

test("takeLock uses the given lock time", () => {
  assert.deepEqual(takeLock("a", now, 20_000), { owner: "a", until: now + 20_000 });
  assert.deepEqual(takeLock("a", now), { owner: "a", until: now + LOCK_MS });
});

test("build ids order by load time, and other formats count as load time 0", () => {
  assert.match(BUILD, /^[0-9a-z]{9}-[0-9a-z]{6}$/);
  assert.equal(buildTime("00000000a-abcdef"), 10);
  assert.ok(buildTime("000000010-aaaaaa") > buildTime("00000000z-aaaaaa"));
  assert.ok(Math.abs(buildTime(BUILD) - Date.now()) < 60_000);
  assert.equal(buildTime("b1"), 0);
  assert.equal(buildTime("00000000a"), 0);
  assert.equal(buildTime(null), 0);
});

test("lockOfBuild frees the lock of an older build and keeps the lock of the same or a newer build", () => {
  const me = "000000010-aaaaaa";
  const same = { owner: `${me}/copy-1`, until: 5 };
  assert.equal(lockOfBuild(same, me), same);
  assert.equal(lockOfBuild({ owner: "000000001-aaaaaa/copy-1", until: 5 }, me), null);
  const newer = { owner: "000000020-aaaaaa/copy-1", until: 5 };
  assert.equal(lockOfBuild(newer, me), newer);
  const sameTime = { owner: "000000010-bbbbbb/copy-1", until: 5 };
  assert.equal(lockOfBuild(sameTime, me), sameTime);
  assert.equal(lockOfBuild(null, me), null);
  assert.equal(lockOfBuild({ until: 5 }, me), null);
});

test("an earlier id format counts as older than any new build", () => {
  const me = "000000010-aaaaaa";
  assert.equal(lockOfBuild({ owner: "abcd1234/copy-1", until: 5 }, me), null);
  assert.equal(lockOfBuild({ owner: "copy-1", until: 5 }, me), null);
  assert.equal(lockOfBuild({ owner: "6f1c2f1e-1111-4222-8333-444455556666", until: 5 }, me), null);
});

test("olderFree false returns the live lock of an older build", () => {
  const older = { owner: "000000001-aaaaaa/copy-1", until: 5 };
  assert.equal(lockOfBuild(older, "000000010-aaaaaa", { olderFree: false }), older);
  assert.equal(lockOfBuild(older, "000000010-aaaaaa", { olderFree: true }), null);
});

test("a newer build's live lock blocks, and its released or expired lock does not", () => {
  const me = "000000010-aaaaaa/copy-1";
  const build = buildOf(me);
  const now = 1_000;
  const live = lockOfBuild({ owner: "000000020-aaaaaa/copy-2", until: now + 100 }, build);
  assert.equal(holdsLock(live, me, now), false);
  assert.equal(shouldFetch({ now, fetchedAt: 0, lock: live, intervalMs: 0, owner: me }), false);
  for (const lock of [{ owner: "000000020-aaaaaa/copy-2", until: 0 }, { owner: "000000020-aaaaaa/copy-2", until: now }]) {
    assert.equal(shouldFetch({ now, fetchedAt: 0, lock: lockOfBuild(lock, build), intervalMs: 0, owner: me }), true);
  }
});

test("ownerId puts the build of this load first, and buildOf reads it back", () => {
    const owner = ownerId("copy-1");
  assert.equal(owner, `${BUILD}/copy-1`);
  assert.equal(buildOf(owner), BUILD);
  assert.equal(lockOfBuild(takeLock(owner, 0), buildOf(owner))?.owner, owner);
  assert.equal(buildOf("copy-1"), null);
  assert.equal(buildOf(null), null);
  assert.equal(lockOfBuild({ owner: "copy-1", until: 5 }, buildOf("copy-1")), null);
});
