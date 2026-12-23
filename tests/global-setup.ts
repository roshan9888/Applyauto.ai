import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";

// Every test run gets its own throwaway data directory — never the project's real data/.
export default function globalSetup() {
  process.env.ROLEFLOW_DATA_DIR = mkdtempSync(path.join(tmpdir(), "applypilot-test-"));
}
