#!/usr/bin/env node
// Minimal zero-dependency checks for camera slot merging (M1) and offline queue purging (M3)
const assert = require("assert");
global.window = global;
require("./js/ui/camera.js");
const App = global.window.App;

// M1: Stale SSE for Dart 1 must NOT wipe locally captured Dart 2 (localOnly=true)
{
  const thumbs = ["data:local1", "data:local2", null];
  const localOnly = [true, true, false];
  const serverThumbs = ["/api/camera/thumb?dart=1", null, null];
  App.mergeCameraSlots(thumbs, localOnly, serverThumbs, u => "http://h" + u);

  assert.strictEqual(thumbs[0], "http://h/api/camera/thumb?dart=1");
  assert.strictEqual(localOnly[0], false);
  assert.strictEqual(thumbs[1], "data:local2");
  assert.strictEqual(localOnly[1], true);
  assert.strictEqual(thumbs[2], null);

  // Once slot 2 is confirmed (localOnly=false), a server-side delete clears it
  localOnly[1] = false;
  App.mergeCameraSlots(thumbs, localOnly, ["/api/camera/thumb?dart=1", null, null], u => "http://h" + u);
  assert.strictEqual(thumbs[1], null);
}

// M3: Deleting a slot or resetting a visit purges matching queued uploads without touching other visits
{
  const q = [
    { visitKey: "m1_L1_V1", dartIndex: 1 },
    { visitKey: "m1_L1_V1", dartIndex: 2 },
    { visitKey: "m1_L1_V2", dartIndex: 1 }
  ];
  assert.strictEqual(App.purgeFallbackQueue(q, "m1_L1_V1", 1), 1);
  assert.strictEqual(q.length, 2);
  assert.strictEqual(q[0].dartIndex, 2);

  // Resetting V2 clears V2 but preserves V1's queued late upload
  assert.strictEqual(App.purgeFallbackQueue(q, "m1_L1_V2", null), 1);
  assert.strictEqual(q.length, 1);
  assert.strictEqual(q[0].visitKey, "m1_L1_V1");
}

console.log("ALL CAMERA LOGIC TESTS PASSED!");
