import assert from "node:assert/strict";
import test from "node:test";
import { readConfig } from "./config.ts";

test("railway listens on the platform port and keeps cookies secure", () => {
  const config = readConfig({
    PORT: "8080",
    RAILWAY_PUBLIC_DOMAIN: "hub.up.railway.app",
    RAILWAY_VOLUME_MOUNT_PATH: "/data",
  });

  assert.equal(config.apiHost, "0.0.0.0");
  assert.equal(config.apiPort, 8080);
  assert.equal(config.webOrigin, "https://hub.up.railway.app");
  assert.equal(config.cookieSecure, true);
  assert.equal(config.databasePath, "/data/hub.sqlite");
  assert.equal(config.storagePath, "/data/storage");
});

test("an explicit origin and password stay local", () => {
  const config = readConfig({
    API_HOST: "127.0.0.1",
    API_PORT: "3001",
    WEB_ORIGIN: "http://127.0.0.1:5173",
    COOKIE_SECURE: "false",
    RAILWAY_PUBLIC_DOMAIN: "hub.up.railway.app",
  });

  assert.equal(config.apiHost, "127.0.0.1");
  assert.equal(config.apiPort, 3001);
  assert.equal(config.webOrigin, "http://127.0.0.1:5173");
  assert.equal(config.cookieSecure, false);
});
