import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { FileStorage, PutObjectInput, StoredObjectInfo } from "./file-storage.ts";

export class LocalFileStorage implements FileStorage {
  readonly driver = "local" as const;

  constructor(private readonly root: string) {}

  async ready(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
    await fs.access(this.root, fs.constants.W_OK);
  }

  async put(input: PutObjectInput): Promise<StoredObjectInfo> {
    const destination = this.resolveKey(input.key);
    await fs.mkdir(path.dirname(destination), { recursive: true });

    try {
      await fs.access(destination);
      throw new Error("A file with this storage key already exists");
    } catch (error) {
      if (!isNotFound(error)) {
        throw error;
      }
    }

    const temporaryPath = path.join(
      path.dirname(destination),
      "." + path.basename(destination) + "." + randomUUID() + ".tmp",
    );

    await fs.writeFile(temporaryPath, input.body);
    await fs.rename(temporaryPath, destination);

    return {
      key: input.key,
      size: input.body.byteLength,
      checksumSha256: checksum(input.body),
    };
  }

  async read(key: string): Promise<Uint8Array> {
    const destination = this.resolveKey(key);
    return new Uint8Array(await fs.readFile(destination));
  }

  async delete(key: string): Promise<void> {
    const destination = this.resolveKey(key);
    await fs.unlink(destination);
  }

  private resolveKey(key: string): string {
    if (key.includes("\0")) {
      throw new Error("Invalid storage key");
    }

    const segments = key.replaceAll("\\", "/").split("/");
    if (segments.length === 0 || segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
      throw new Error("Invalid storage key");
    }

    const root = path.resolve(this.root);
    const destination = path.resolve(root, ...segments);
    if (destination !== root && !destination.startsWith(root + path.sep)) {
      throw new Error("Invalid storage key");
    }

    return destination;
  }
}

function checksum(body: Uint8Array): string {
  return createHash("sha256").update(body).digest("hex");
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
