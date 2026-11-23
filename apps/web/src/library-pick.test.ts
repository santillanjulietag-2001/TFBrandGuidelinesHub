import assert from "node:assert/strict";
import test from "node:test";
import { canPickLibraryAsset, libraryPickHaystack, type LibraryPick } from "./library-pick.ts";

function asset(overrides: Partial<LibraryPick> & Pick<LibraryPick, "id" | "name">): LibraryPick {
  return { file: null, ...overrides };
}

test("a palette color and a combination can be picked like any other asset", () => {
  const color = asset({
    id: "pea",
    name: "Pea",
    file: { originalName: "Pea.png" },
    palette: { role: "member" },
    colors: [{ label: "HEX", value: "#00C853" }],
  });
  const mix = asset({
    id: "primary",
    name: "Primary",
    combination: { label: "Primary", note: "Mint on Pea." },
  });
  const empty = asset({ id: "blank", name: "Blank" });

  assert.equal(canPickLibraryAsset(color), true);
  assert.equal(canPickLibraryAsset(mix), true);
  assert.equal(canPickLibraryAsset(empty), false);
  assert.equal(libraryPickHaystack(color).includes("pea"), true);
  assert.equal(libraryPickHaystack(mix, ["Pea", "Mint"]).includes("pea"), true);
});
