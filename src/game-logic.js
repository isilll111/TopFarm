export const MAX_ANIMALS = 12;

export function hasAnimalCapacity(count) {
  return count < MAX_ANIMALS;
}

export function createIslandPolygon() {
  return Array.from({ length: 48 }, (_, index) => {
    const angle = (index / 48) * Math.PI * 2;
    const radiusX = 11.2 + Math.sin(index * 1.7) * 0.55 + Math.sin(index * 3.4) * 0.25;
    const radiusY = 9.7 + Math.cos(index * 2.1) * 0.45;
    return [7.5 + Math.cos(angle) * radiusX, 7.5 + Math.sin(angle) * radiusY];
  });
}

export function pointInPolygon(x, y, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [xi, yi] = vertices[i];
    const [xj, yj] = vertices[j];
    const intersects = (yi > y) !== (yj > y)
      && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function screenToTile(px, py, {
  width,
  height,
  cameraX = 0,
  cameraY = 0,
  zoom = 1,
  tileWidth,
  tileHeight
}) {
  const worldX = width / 2 + (px - width / 2 - cameraX) / zoom;
  const worldY = height * 0.42 + (py - height * 0.42 - cameraY) / zoom;
  const a = worldX - width / 2;
  const b = worldY - height * 0.42;
  return {
    x: Math.round((a / (tileWidth / 2) + b / (tileHeight / 2)) / 2),
    y: Math.round((b / (tileHeight / 2) - a / (tileWidth / 2)) / 2)
  };
}

export function worldPositionToTile(x, y) {
  return { x: Math.round(x), y: Math.round(y) };
}

export function findOpenPosition(preferred, isValid, maxRadius = 3) {
  if (isValid(preferred.x, preferred.y)) return preferred;
  for (let radius = 0.5; radius <= maxRadius; radius += 0.5) {
    for (let step = 0; step < 16; step++) {
      const angle = (step / 16) * Math.PI * 2;
      const x = preferred.x + Math.cos(angle) * radius;
      const y = preferred.y + Math.sin(angle) * radius;
      if (isValid(x, y)) return { x, y };
    }
  }
  return null;
}

export function migrateSaveData(data) {
  if (!data || !Array.isArray(data.map) || data.map.length !== 15) return null;
  if (data.version === 2) return { ...data, version: 3 };
  if (data.version === 3) return data;
  return null;
}
