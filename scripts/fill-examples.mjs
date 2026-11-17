import fs from "node:fs";
import zlib from "node:zlib";

const origin = "http://127.0.0.1:5173";

function adminPassword() {
  if (process.env.ADMIN_PASSWORD) {
    return process.env.ADMIN_PASSWORD;
  }
  const envFile = new URL("../.env", import.meta.url);
  const match = fs.readFileSync(envFile, "utf8").match(/^ADMIN_PASSWORD=(.*)$/m);
  const password = match?.[1]?.trim() ?? "";
  if (!password) {
    throw new Error("Set ADMIN_PASSWORD in .env before running this script.");
  }
  return password;
}

const examples = [
  ["Example logo", "ec1eb1f8-3355-4895-a7a0-c8b9c5a87dcf", "example-logo.png", ["example", "logo"], paintLogo],
  ["Example wordmark", "ec1eb1f8-3355-4895-a7a0-c8b9c5a87dcf", "example-wordmark.png", ["example", "logo"], paintWordmark],
  ["Example co-brand", "6b924d40-4fae-43ec-9c9f-f8640eb6c149", "example-cobrand.png", ["example", "logo"], paintCobrand],
  ["Example color palette", "174bde4f-df9b-4d87-bb71-440ba2c5df8b", "example-colors.png", ["example", "color"], paintColors],
  ["Example type scale", "2ae6d836-42df-4556-a58d-570b38fedd9b", "example-type.png", ["example", "type"], paintType],
  ["Example icons", "1bb2dec4-3a89-4462-84d2-47c6013f133c", "example-icons.png", ["example", "icon"], paintIcons],
  ["Example pattern", "54dfd85d-e028-47e4-b1e4-ced2c2f69c3f", "example-pattern.png", ["example", "pattern"], paintPattern],
  ["Example illustration", "07d7e0ff-981c-4eff-a35a-2ebc0eafe0b2", "example-illustration.png", ["example", "illustration"], paintIllustration],
  ["Example harbor photo", "b4db80a7-a557-4f4f-bfa2-b81d27a78912", "example-harbor.png", ["example", "photo"], paintHarbor],
  ["Example table photo", "b4db80a7-a557-4f4f-bfa2-b81d27a78912", "example-table.png", ["example", "photo"], paintTable],
  ["Example texture", "a1f05b08-a8c6-4aa1-90bd-e411cd26f4d3", "example-texture.png", ["example", "texture"], paintTexture],
  ["Example social post", "66a3b41f-d504-411c-b546-dcc6de6d1ff8", "example-social.png", ["example", "social"], paintSocial],
  ["Example presentation", "25d2ff87-c634-4e1e-8ca8-73126ce32430", "example-presentation.png", ["example", "presentation"], paintSlide],
  ["Example document cover", "c41d80c2-60fe-47e7-b6e3-e79f53a3d319", "example-document.png", ["example", "document"], paintDocument],
];

const login = await fetch(origin + "/api/admin/session", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "admin@example.com", password: adminPassword() }),
});
if (!login.ok) {
  throw new Error("Sign-in failed");
}
const cookie = login.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ");

const existing = await fetch(origin + "/api/admin/assets", { headers: { cookie } });
const byName = new Map((await existing.json()).map((asset) => [asset.name, asset.id]));

for (const [name, categoryId, filename, tags, paint] of examples) {
  let assetId = byName.get(name);
  if (!assetId) {
    const created = await fetch(origin + "/api/admin/assets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        name,
        description: "Example file so the library layout can be reviewed. It is not a real brand asset.",
        usageInstructions: "Replace this example with the file you want to keep.",
        categoryId,
        status: "published",
        includeInSimplified: tags.includes("logo") || tags.includes("color"),
        tags,
      }),
    });
    if (!created.ok) {
      throw new Error(await created.text());
    }
    assetId = (await created.json()).id;
  }
  const png = pngBuffer(960, 720, paint);
  const body = new FormData();
  body.set("file", new Blob([png], { type: "image/png" }), filename);
  const uploaded = await fetch(origin + "/api/admin/assets/" + assetId + "/file", {
    method: "POST",
    headers: { cookie },
    body,
  });
  if (!uploaded.ok) {
    throw new Error(name + " " + (await uploaded.text()));
  }
  console.log("updated " + name);
}

function pngBuffer(width, height, paint) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = paint(x, y, width, height);
      const index = row + 1 + x * 4;
      raw[index] = r;
      raw[index + 1] = g;
      raw[index + 2] = b;
      raw[index + 3] = 255;
    }
  }
  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", Buffer.from([...uint32(width), ...uint32(height), 8, 6, 0, 0, 0])),
    chunk("IDAT", compressed),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([Buffer.from(uint32(data.length)), body, Buffer.from(uint32(crc32(body)))]);
}

function uint32(value) {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ~crc >>> 0;
}

function mix(a, b, t) {
  return a.map((channel, index) => Math.round(channel + (b[index] - channel) * t));
}

function paintLogo(x, y, w, h) {
  const dx = x - w * 0.5;
  const dy = y - h * 0.48;
  return dx * dx + dy * dy < 180 * 180 ? [16, 122, 72] : [244, 241, 234];
}

function paintWordmark(x, y, w, h) {
  const band = y > h * 0.42 && y < h * 0.58 && x > w * 0.12 && x < w * 0.88;
  return band ? [24, 24, 24] : [250, 250, 248];
}

function paintCobrand(x, y, w, h) {
  const left = (x - w * 0.38) ** 2 + (y - h * 0.5) ** 2 < 120 ** 2;
  const right = (x - w * 0.62) ** 2 + (y - h * 0.5) ** 2 < 120 ** 2;
  if (left && right) return [255, 196, 87];
  if (left) return [16, 122, 72];
  if (right) return [28, 58, 92];
  return [245, 245, 243];
}

function paintColors(x, y, w) {
  const bands = [
    [16, 122, 72],
    [28, 58, 92],
    [255, 196, 87],
    [232, 93, 76],
  ];
  return bands[Math.min(bands.length - 1, Math.floor((x / w) * bands.length))];
}

function paintType(x, y, w, h) {
  const lines = [0.28, 0.4, 0.5, 0.6, 0.7];
  const widths = [0.62, 0.48, 0.7, 0.55, 0.34];
  for (let index = 0; index < lines.length; index += 1) {
    const top = h * lines[index];
    if (y > top && y < top + (index === 0 ? 18 : 8) && x > w * 0.14 && x < w * (0.14 + widths[index])) {
      return index === 0 ? [24, 24, 24] : [90, 90, 90];
    }
  }
  return [250, 250, 248];
}

function paintIcons(x, y, w, h) {
  const col = Math.floor(((x / w) * 3));
  const row = Math.floor(((y / h) * 2));
  const cx = ((col + 0.5) / 3) * w;
  const cy = ((row + 0.5) / 2) * h;
  const colors = [[16, 122, 72], [28, 58, 92], [232, 93, 76], [255, 196, 87], [90, 90, 90], [16, 122, 72]];
  const inside = (x - cx) ** 2 + (y - cy) ** 2 < 54 ** 2;
  return inside ? colors[row * 3 + col] : [246, 246, 244];
}

function paintPattern(x, y) {
  const cell = 48;
  const dx = (x % cell) - cell / 2;
  const dy = (y % cell) - cell / 2;
  return dx * dx + dy * dy < 8 * 8 ? [16, 122, 72] : [236, 244, 239];
}

function paintIllustration(x, y, w, h) {
  const sun = (x - w * 0.72) ** 2 + (y - h * 0.28) ** 2 < 70 ** 2;
  if (sun) return [255, 196, 87];
  if (y > h * 0.62) return [16, 122, 72];
  if (y > h * 0.48 + Math.sin(x / 40) * 18) return [46, 140, 92];
  return [186, 220, 236];
}

function paintHarbor(x, y, w, h) {
  const sky = mix([120, 176, 214], [232, 214, 186], y / (h * 0.62));
  if (y < h * 0.58) return sky;
  const wave = Math.sin(x / 28 + y / 10) * 8;
  return y + wave > h * 0.72 ? [18, 74, 112] : [36, 120, 150];
}

function paintTable(x, y, w, h) {
  if (y > h * 0.58) return mix([92, 58, 36], [166, 112, 72], x / w);
  return mix([250, 236, 214], [214, 168, 122], y / h);
}

function paintTexture(x, y) {
  const noise = ((x * 13 + y * 29) % 37) / 37;
  return mix([214, 206, 196], [120, 108, 96], noise);
}

function paintSocial(x, y, w, h) {
  if (y < h * 0.62) return [16, 122, 72];
  if (x > w * 0.12 && x < w * 0.7 && y > h * 0.72 && y < h * 0.8) return [255, 255, 255];
  return [244, 241, 234];
}

function paintSlide(x, y, w, h) {
  if (x < w * 0.08) return [16, 122, 72];
  if (y > h * 0.22 && y < h * 0.34 && x > w * 0.16 && x < w * 0.72) return [24, 24, 24];
  if (y > h * 0.42 && y < h * 0.48 && x > w * 0.16 && x < w * 0.6) return [140, 140, 140];
  return [250, 250, 248];
}

function paintDocument(x, y, w, h) {
  const page = x > w * 0.18 && x < w * 0.82 && y > h * 0.08 && y < h * 0.92;
  if (!page) return [230, 230, 228];
  if (y > h * 0.18 && y < h * 0.24 && x > w * 0.26 && x < w * 0.7) return [24, 24, 24];
  if (x > w * 0.26 && x < w * 0.74 && (y % 28) > 18 && y > h * 0.32 && y < h * 0.8) return [170, 170, 170];
  return [255, 255, 255];
}
