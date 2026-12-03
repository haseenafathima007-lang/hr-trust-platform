import { escalations } from "./escalations";
import { freshness } from "./freshness";
import { offboarding } from "./offboarding";

async function runAll() {
  await escalations();
  await freshness();
  await offboarding();
}

void runAll().catch(() => {
  console.error("Scheduled jobs failed");
  process.exitCode = 1;
});
