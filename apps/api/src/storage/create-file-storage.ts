import type { StorageDriver } from "@tfhub/shared";
import type { FileStorage } from "./file-storage.ts";
import { LocalFileStorage } from "./local-file-storage.ts";

export function createFileStorage(driver: StorageDriver, storagePath: string): FileStorage {
  switch (driver) {
    case "local":
      return new LocalFileStorage(storagePath);
    default: {
      const unsupported: never = driver;
      throw new Error("Storage driver is not implemented: " + unsupported);
    }
  }
}
