import fs from "node:fs";
import path from "node:path";

const WORKSPACE_FILE = "pnpm-workspace.yaml";

export function findRepoRoot(startDirectory: string): string {
  let current = path.resolve(startDirectory);

  while (true) {
    if (fs.existsSync(path.join(current, WORKSPACE_FILE))) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      throw new Error("Could not find the repository root from " + startDirectory);
    }
    current = parent;
  }
}

export function loadRepoEnv(repoRoot: string): void {
  const envPath = path.join(repoRoot, ".env");
  if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }
}
