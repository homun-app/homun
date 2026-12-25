# Local queue health

The existing authenticated daemon RPC `ping` still returns `pong` and `pid`. The additional `queue` field reports the last observed worker cycle without inspecting or claiming jobs. Older versions can omit it. No response means the client cannot determine queue health.

| State | Interpretation |
| --- | --- |
| starting | No cycle observed yet |
| ready | Lease recovery and the claim scan completed within 90 seconds |
| stale | Last successful scan is older than 90 seconds or the clock moved behind its timestamp |
| failed | A scan threw an error that propagated to its caller |
| paused | The work gate prevented the latest scan |
| stopped | The periodic worker was explicitly stopped |

`lastCycleAgoMs` is the elapsed wall time since the start of the last successful scan, or null without a usable timestamp. The 90-second limit allows transient delays against the normal one-second interval. A stale sample can occur after sleep. A later successful scan clears it. An empty queue can be healthy and a successful scan says nothing about individual job progress. Reading this signal does not change scheduling, error handling or permissions.

Run the worker health test with a temporary profile. After a desktop build, scripts/automation/daemon-smoke.mjs checks the live signal across two starts.
