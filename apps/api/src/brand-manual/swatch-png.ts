import { PNG } from "pngjs";

export function solidPng(hex: string, width = 240, height = 160): Buffer {
  const png = new PNG({ width, height });
  fill(png, 0, 0, width, height, hex);
  return PNG.sync.write(png);
}

export function stripPng(hexes: string[]): Buffer {
  const swatchWidth = 72;
  const swatchHeight = 96;
  const gap = 8;
  const pad = 12;
  const width = pad * 2 + hexes.length * swatchWidth + Math.max(hexes.length - 1, 0) * gap;
  const height = pad * 2 + swatchHeight;
  const png = new PNG({ width, height });
  fill(png, 0, 0, width, height, "F4F1EA");
  hexes.forEach((hex, index) => {
    const x = pad + index * (swatchWidth + gap);
    fill(png, x, pad, swatchWidth, swatchHeight, hex);
  });
  return PNG.sync.write(png);
}

function fill(png: PNG, x: number, y: number, width: number, height: number, hex: string): void {
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      const index = (row * png.width + column) * 4;
      png.data[index] = red;
      png.data[index + 1] = green;
      png.data[index + 2] = blue;
      png.data[index + 3] = 255;
    }
  }
}
