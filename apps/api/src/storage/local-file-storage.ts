import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FileStorage, PutObjectInput, PutStreamInput, StoredObjectInfo } from "./file-storage.ts";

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
    await assertAbsent(destination);

    const temporaryPath = temporaryFile(destination);
    await fs.writeFile(temporaryPath, input.body);
    await fs.rename(temporaryPath, destination);

    return {
      key: input.key,
      size: input.body.byteLength,
      checksumSha256: checksum(input.body),
    };
  }

  async putStream(input: PutStreamInput): Promise<StoredObjectInfo> {
    const destination = this.resolveKey(input.key);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await assertAbsent(destination);

    const temporaryPath = temporaryFile(destination);
    const hash = createHash("sha256");
    let size = 0;
    const hasher = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        hash.update(bytes);
        size += bytes.byteLength;
        callback(null, bytes);
      },
    });

    const source = input.body instanceof Readable ? input.body : Readable.from(input.body);
    try {
      await pipeline(source, hasher, createWriteStream(temporaryPath));
      await fs.rename(temporaryPath, destination);
    } catch (error) {
      await fs.unlink(temporaryPath).catch(() => undefined);
      throw error;
    }

    return {
      key: input.key,
      size,
      checksumSha256: hash.digest("hex"),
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

function temporaryFile(destination: string): string {
  return path.join(path.dirname(destination), "." + path.basename(destination) + "." + randomUUID() + ".tmp");
}

async function assertAbsent(destination: string): Promise<void> {
  try {
    await fs.access(destination);
  } catch (error) {
    if (isNotFound(error)) {
      return;
    }
    throw error;
  }
  throw new Error("A file with this storage key already exists");
}

function checksum(body: Uint8Array): string {
  return createHash("sha256").update(body).digest("hex");
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
