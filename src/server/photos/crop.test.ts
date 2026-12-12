import assert from "node:assert/strict";
import { describe, it } from "node:test";

import sharp from "sharp";

import { boxToCropRect, cropFrame, isBox2d } from "./crop";

describe("boxToCropRect", () => {
  it("maps a 0–1000 box to pixels with padding", () => {
    assert.deepEqual(boxToCropRect([250, 250, 750, 750], 1000, 800, 0.1), {
      left: 200,
      top: 160,
      width: 600,
      height: 480,
    });
  });

  it("clamps to the image edges", () => {
    assert.deepEqual(boxToCropRect([0, 900, 500, 1100], 1000, 1000, 0.1), {
      left: 890,
      top: 0,
      width: 110,
      height: 550,
    });
  });

  it("rejects degenerate boxes", () => {
    assert.equal(boxToCropRect([500, 500, 502, 900], 1000, 1000), null);
  });
});

describe("isBox2d", () => {
  it("accepts four finite numbers only", () => {
    assert.ok(isBox2d([1, 2, 3, 4]));
    assert.ok(!isBox2d([1, 2, 3]));
    assert.ok(!isBox2d([1, 2, 3, "4"]));
  });
});

describe("cropFrame", () => {
  it("crops and bounds the output size", async () => {
    const frame = await sharp({
      create: { width: 1600, height: 1200, channels: 3, background: "#808080" },
    })
      .jpeg()
      .toBuffer();
    const cropped = await cropFrame(frame, [0, 0, 500, 500], 800);
    const meta = await sharp(cropped).metadata();
    assert.equal(meta.format, "jpeg");
    assert.ok(meta.width! <= 800 && meta.height! <= 800);
    assert.ok(Math.abs(meta.width! / meta.height! - 880 / 660) < 0.02);
  });
});
