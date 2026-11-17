export type PutObjectInput = {
  key: string;
  body: Uint8Array;
  contentType: string;
};

export type PutStreamInput = {
  key: string;
  body: AsyncIterable<Uint8Array>;
  contentType: string;
};

export type StoredObjectInfo = {
  key: string;
  size: number;
  checksumSha256: string;
};

/**
 * Storage contract used by the API.
 * The local driver writes to disk. A future S3 driver must keep the same keys
 * and return the original bytes unchanged.
 */
export interface FileStorage {
  readonly driver: "local";
  ready(): Promise<void>;
  put(input: PutObjectInput): Promise<StoredObjectInfo>;
  putStream(input: PutStreamInput): Promise<StoredObjectInfo>;
  read(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
}
