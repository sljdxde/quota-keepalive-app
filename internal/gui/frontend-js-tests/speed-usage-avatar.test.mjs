import assert from "node:assert/strict";
import test from "node:test";

import { popAvatarMarkup } from "../frontend/assets/speed-usage.js";

test("pop leaderboard avatar is deterministic for the same participant", function () {
  assert.equal(popAvatarMarkup("Kestrel", 1), popAvatarMarkup("Kestrel", 1));
  assert.equal(popAvatarMarkup("Kestrel", 1), popAvatarMarkup("Kestrel", 42));
});

test("pop leaderboard avatar varies across participants", function () {
  const first = popAvatarMarkup("Kestrel", 1);
  const second = popAvatarMarkup("林深", 2);
  assert.notEqual(first, second);
  assert.match(first, /class="su-rank-avatar su-pop-avatar"/);
  assert.match(first, /<svg viewBox="0 0 48 48"/);
  assert.doesNotMatch(first, />K</);
});
