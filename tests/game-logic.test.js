import test from "node:test";
import assert from "node:assert/strict";
import {
  createIslandPolygon,
  findOpenPosition,
  hasAnimalCapacity,
  migrateSaveData,
  pointInPolygon,
  screenToTile,
  worldPositionToTile
} from "../src/game-logic.js";

test("screenToTile reverses camera translation and zoom", () => {
  const camera = { x: 137, y: -82, zoom: 1.8 };
  const viewport = { width: 1280, height: 720, tileWidth: 68, tileHeight: 34 };
  const tile = { x: 6, y: 9 };
  const worldX = viewport.width / 2 + (tile.x - tile.y) * viewport.tileWidth / 2;
  const worldY = viewport.height * 0.42 + (tile.x + tile.y) * viewport.tileHeight / 2;
  const screenX = viewport.width / 2 + camera.x + worldX * camera.zoom - viewport.width / 2 * camera.zoom;
  const screenY = viewport.height * 0.42 + camera.y + worldY * camera.zoom - viewport.height * 0.42 * camera.zoom;

  assert.deepEqual(screenToTile(screenX, screenY, {
    ...viewport,
    cameraX: camera.x,
    cameraY: camera.y,
    zoom: camera.zoom
  }), tile);
});

test("player selection is independent of camera transforms", () => {
  assert.deepEqual(worldPositionToTile(7.5, 9.3), { x: 8, y: 9 });
});

test("island collision accepts interior points and rejects water", () => {
  const island = createIslandPolygon();
  assert.equal(pointInPolygon(7.5, 9.3, island), true);
  assert.equal(pointInPolygon(0.15, 14.85, island), false);
});

test("animal placement searches for a free position and respects the limit radius", () => {
  const position = findOpenPosition({ x: 5, y: 5 }, (x, y) => x > 5.4 && y < 5.4, 1);
  assert.ok(position);
  assert.ok(position.x > 5.4 && position.y < 5.4);
  assert.equal(findOpenPosition({ x: 5, y: 5 }, () => false, 1), null);
  assert.equal(hasAnimalCapacity(11), true);
  assert.equal(hasAnimalCapacity(12), false);
});

test("save migration upgrades v2 data and rejects unsupported versions", () => {
  const oldSave = { version: 2, map: Array.from({ length: 15 }, () => []) };
  assert.equal(migrateSaveData(oldSave).version, 3);
  assert.equal(migrateSaveData({ ...oldSave, version: 4 }), null);
  assert.equal(migrateSaveData({ version: 2, map: [] }), null);
});
