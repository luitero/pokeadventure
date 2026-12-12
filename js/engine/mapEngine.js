export class MapEngine {
  constructor(canvas, dataLoader) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.data = dataLoader;

    // Authentic GBA crisp zoom: 28px per tile (~13.7 x 10.3 visible tiles on 384x288)
    this.tileSize = 28;
    this.currentMap = null;
    this.lastState = null;

    // Smooth visual interpolation (60fps walking)
    this.renderX = 9;
    this.renderY = 7;
    this.stepFrame = 0;
    this.animStart = performance.now();

    const assetVer = 'v10';
    this.tileset = new Image();
    this.tilesetLoaded = false;
    this.tileset.onload = () => {
      this.tilesetLoaded = true;
      if (this.lastState) this.render(this.lastState);
    };
    this.tileset.src = `./assets/tilesets/hoenn_tileset.png?${assetVer}`;

    this.trainerSheet = new Image();
    this.trainerLoaded = false;
    this.trainerSheet.onload = () => {
      this.trainerLoaded = true;
      if (this.lastState) this.render(this.lastState);
    };
    this.trainerSheet.src = `./assets/sprites/characters/brendan.png?${assetVer}`;
  }

  async setMap(mapId, state, customSpawn = null) {
    this.currentMap = await this.data.loadMap(mapId);
    const { region } = this.data.getMapMeta(mapId);
    state.world.regionId = region.id;
    state.world.mapId = mapId;

    let sx = customSpawn ? customSpawn.x : (this.currentMap.spawn?.x ?? 9);
    let sy = customSpawn ? customSpawn.y : (this.currentMap.spawn?.y ?? 7);

    // Safety guard: if an older save puts the player out of bounds or inside a new building/tree, snap to map spawn
    if (
      sx < 0 || sy < 0 ||
      sx >= this.currentMap.width || sy >= this.currentMap.height ||
      !this.isWalkable(this.getTile(sx, sy))
    ) {
      sx = this.currentMap.spawn?.x ?? 9;
      sy = this.currentMap.spawn?.y ?? 7;
    }

    state.world.x = sx;
    state.world.y = sy;
    this.renderX = sx;
    this.renderY = sy;
    this.lastState = state;
    this.render(state);
  }

  getTile(x, y) {
    if (!this.currentMap) return 1;
    if (y < 0 || y >= this.currentMap.height || x < 0 || x >= this.currentMap.width) return 1;
    return this.currentMap.tiles[y][x];
  }

  isWalkable(tile) {
    // Grass (0), Tall Grass (2), Path (3), Warp (7), Cobble Plaza (13), Flowers (15)
    return tile === 0 || tile === 2 || tile === 3 || tile === 7 || tile === 13 || tile === 15;
  }

  tryMove(state, dir) {
    if (!this.currentMap) return { moved: false };
    state.world.dir = dir;
    let nx = state.world.x;
    let ny = state.world.y;
    if (dir === 'up') ny--;
    else if (dir === 'down') ny++;
    else if (dir === 'left') nx--;
    else if (dir === 'right') nx++;

    const tile = this.getTile(nx, ny);
    if (tile === 5) return { moved: false, interact: 'pokecenter' };
    if (tile === 6) return { moved: false, interact: 'gym' };
    if (tile === 9) return { moved: false, interact: 'pokemart' };
    if (!this.isWalkable(tile)) return { moved: false };

    state.world.x = nx;
    state.world.y = ny;
    this.stepFrame = (this.stepFrame + 1) % 4;

    const warp = (this.currentMap.warps || []).find(w => w.x === nx && w.y === ny);
    if (warp) return { moved: true, warp };
    if (tile === 2) return { moved: true, inTallGrass: true };
    return { moved: true, inTallGrass: false };
  }

  interactFacing(state) {
    let tx = state.world.x;
    let ty = state.world.y;
    if (state.world.dir === 'up') ty--;
    else if (state.world.dir === 'down') ty++;
    else if (state.world.dir === 'left') tx--;
    else if (state.world.dir === 'right') tx++;
    const tile = this.getTile(tx, ty);
    if (tile === 5) return 'pokecenter';
    if (tile === 6) return 'gym';
    if (tile === 9) return 'pokemart';
    if (tile === 17) return 'sign';
    return null;
  }

  findNextStepToTallGrass(state) {
    if (!this.currentMap) return null;
    const w = this.currentMap.width;
    const h = this.currentMap.height;
    const sx = state.world.x;
    const sy = state.world.y;
    const visited = new Uint8Array(w * h);
    const queue = [{ x: sx, y: sy, firstDir: null }];
    visited[sy * w + sx] = 1;

    const dirs = [
      { d: 'up', dx: 0, dy: -1 },
      { d: 'down', dx: 0, dy: 1 },
      { d: 'left', dx: -1, dy: 0 },
      { d: 'right', dx: 1, dy: 0 }
    ];

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      for (const { d, dx, dy } of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const idx = ny * w + nx;
        if (visited[idx]) continue;
        const t = this.currentMap.tiles[ny][nx];
        // Avoid stepping onto warps automatically while searching for grass
        if (!this.isWalkable(t) || t === 7) continue;
        visited[idx] = 1;
        const fDir = cur.firstDir || d;
        if (t === 2) return fDir;
        queue.push({ x: nx, y: ny, firstDir: fDir });
      }
    }
    return null;
  }

  drawSprite(sx, sy, sw, sh, dx, dy, dw, dh) {
    this.ctx.drawImage(
      this.tileset,
      sx * 16, sy * 16, sw * 16, sh * 16,
      Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh)
    );
  }

  render(state) {
    if (!this.currentMap) return;
    this.lastState = state;

    // Smooth visual walking interpolation towards logical grid coords
    const lerp = 0.24;
    if (Math.hypot(state.world.x - this.renderX, state.world.y - this.renderY) > 2.5) {
      this.renderX = state.world.x;
      this.renderY = state.world.y;
    } else {
      this.renderX += (state.world.x - this.renderX) * lerp;
      this.renderY += (state.world.y - this.renderY) * lerp;
      if (Math.abs(state.world.x - this.renderX) < 0.02) this.renderX = state.world.x;
      if (Math.abs(state.world.y - this.renderY) < 0.02) this.renderY = state.world.y;
    }

    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    const T = this.tileSize;
    const mapW = this.currentMap.width * T;
    const mapH = this.currentMap.height * T;

    // Camera smoothly centered on Brendan, clamped to map bounds
    let camX = Math.round(this.renderX * T + T / 2 - this.canvas.width / 2);
    let camY = Math.round(this.renderY * T + T / 2 - this.canvas.height / 2);
    camX = Math.max(0, Math.min(Math.max(0, mapW - this.canvas.width), camX));
    camY = Math.max(0, Math.min(Math.max(0, mapH - this.canvas.height), camY));

    ctx.fillStyle = '#1d4d34';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    if (!this.tilesetLoaded) {
      ctx.fillStyle = '#4ea86d';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Cargando mapa GBA...', this.canvas.width / 2, this.canvas.height / 2);
      return;
    }

    const now = performance.now() - this.animStart;
    const animFrame = Math.floor(now / 520) % 2;
    const pulse = 0.65 + 0.35 * Math.sin(now / 260);

    // Collect Y-sorted vertical objects (buildings, trees, lampposts, gym signs, Brendan)
    const drawables = [];

    const isPathLike = (t) => t === 3 || t === 7;

    // PASS 1: Ground layer (grass, cobble, paths, animated water, animated flowers, tall grass, fences, signs)
    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        const tile = this.currentMap.tiles[y][x];
        const dx = x * T - camX;
        const dy = y * T - camY;

        // Always collect large buildings even if anchor is slightly off-screen so roof doesn't pop out
        if (tile === 5 || tile === 6 || tile === 8 || tile === 9 || tile === 10 || tile === 11) {
          drawables.push({ sortY: y + 0.25, kind: 'building', tile, x, y });
        }

        if (dx + T * 2 < 0 || dy + T * 2 < 0 || dx - T > this.canvas.width || dy - T > this.canvas.height) {
          continue;
        }

        // Base Hoenn grass
        const gCol = ((x + y) % 2 === 0) ? 0 : 1;
        this.drawSprite(gCol, 0, 1, 1, dx, dy, T, T);

        if (tile === 13) {
          // Cobblestone city plaza
          this.drawSprite(11, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 15) {
          // Animated swaying GBA flowers
          this.drawSprite(animFrame === 0 ? 2 : 3, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 2) {
          // Tall grass
          this.drawSprite(4, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 3 || tile === 7) {
          // Auto-tiled 3x3 path
          const up = isPathLike(this.getTile(x, y - 1));
          const dn = isPathLike(this.getTile(x, y + 1));
          const lt = isPathLike(this.getTile(x - 1, y));
          const rt = isPathLike(this.getTile(x + 1, y));
          const px = !lt ? 0 : (!rt ? 2 : 1);
          const py = !up ? 1 : (!dn ? 3 : 2);
          this.drawSprite(px, py, 1, 1, dx, dy, T, T);

          if (tile === 7) {
            // Subtle glowing golden GBA warp chevron
            ctx.fillStyle = `rgba(250, 204, 21, ${pulse.toFixed(2)})`;
            ctx.beginPath();
            const cx = dx + T / 2;
            const cy = dy + T / 2;
            if (y === 0) {
              ctx.moveTo(cx, cy - 7); ctx.lineTo(cx + 7, cy + 4); ctx.lineTo(cx - 7, cy + 4);
            } else {
              ctx.moveTo(cx, cy + 7); ctx.lineTo(cx + 7, cy - 4); ctx.lineTo(cx - 7, cy - 4);
            }
            ctx.closePath();
            ctx.fill();
          }
        } else if (tile === 4) {
          // Animated shimmering water + sandy GBA shoreline border
          this.drawSprite(animFrame === 0 ? 5 : 6, 0, 1, 1, dx, dy, T, T);
          ctx.fillStyle = '#e8d098';
          if (this.getTile(x, y - 1) !== 4) ctx.fillRect(dx, dy, T, 3);
          if (this.getTile(x, y + 1) !== 4) ctx.fillRect(dx, dy + T - 2, T, 2);
          if (this.getTile(x - 1, y) !== 4) ctx.fillRect(dx, dy, 3, T);
          if (this.getTile(x + 1, y) !== 4) ctx.fillRect(dx + T - 3, dy, 3, T);
        } else if (tile === 12) {
          this.drawSprite(10, 0, 1, 1, dx, dy, T, T); // Wooden fence
        } else if (tile === 16) {
          this.drawSprite(7, 0, 1, 1, dx, dy, T, T);  // Bush
        } else if (tile === 17) {
          this.drawSprite(8, 0, 1, 1, dx, dy, T, T);  // Wooden sign
        } else if (tile === 18) {
          this.drawSprite(9, 0, 1, 1, dx, dy, T, T);  // Mailbox
        } else if (tile === 1) {
          drawables.push({ sortY: y + 0.1, kind: 'pine', x, y });
        } else if (tile === 14) {
          drawables.push({ sortY: y + 0.15, kind: 'lush', x, y });
        } else if (tile === 19) {
          drawables.push({ sortY: y + 0.2, kind: 'lamp', x, y });
        } else if (tile === 20) {
          drawables.push({ sortY: y + 0.2, kind: 'gymsign', x, y });
        }
      }
    }

    // Add Brendan to Y-sorted layer
    drawables.push({ sortY: this.renderY + 0.35, kind: 'player' });

    // Sort back-to-front so Brendan walks naturally in front of roofs and behind southern trees
    drawables.sort((a, b) => a.sortY - b.sortY);

    // PASS 2: Draw Y-sorted sprites
    for (const item of drawables) {
      if (item.kind === 'pine') {
        const dx = item.x * T - camX;
        const dy = item.y * T - camY;
        this.drawSprite(3, 1, 2, 2, dx - 5, dy - 10, T + 10, T + 12);
      } else if (item.kind === 'lush') {
        const dx = item.x * T - camX;
        const dy = item.y * T - camY;
        this.drawSprite(5, 1, 3, 3, dx - 9, dy - 16, T + 18, T + 18);
      } else if (item.kind === 'lamp') {
        const dx = item.x * T - camX;
        const dy = item.y * T - camY;
        this.drawSprite(13, 0, 1, 2, dx + 2, dy - T + 2, T - 4, T * 2 - 4);
      } else if (item.kind === 'gymsign') {
        const dx = item.x * T - camX;
        const dy = item.y * T - camY;
        this.drawSprite(12, 0, 1, 2, dx + 2, dy - T + 6, T - 4, T * 2 - 8);
      } else if (item.kind === 'building') {
        const dx = item.x * T - camX;
        const dy = item.y * T - camY;
        if (item.tile === 5) {
          // 4x4 Pokémon Center -> spans 3 tiles wide x 2.7 tiles tall anchored cleanly over (ax-1..ax+1, ay-1..ay)
          this.drawSprite(0, 4, 4, 4, dx - T * 1.0, dy - T * 1.7, T * 3.0, T * 2.75);
        } else if (item.tile === 9) {
          // 4x4 Poké Mart
          this.drawSprite(4, 4, 4, 4, dx - T * 1.0, dy - T * 1.7, T * 3.0, T * 2.75);
        } else if (item.tile === 6) {
          // 4x3 Clean Pokémon Gym (spans ax-1..ax+2 -> 3.6 tiles wide x 2.55 tiles tall)
          this.drawSprite(8, 4, 4, 3, dx - T * 1.25, dy - T * 1.5, T * 3.6, T * 2.55);
        } else if (item.tile === 8) {
          // 3x4 Red-Roof House (spans ax-1..ax+1 -> 2.8 tiles wide x 2.7 tiles tall)
          this.drawSprite(12, 4, 3, 4, dx - T * 0.9, dy - T * 1.65, T * 2.8, T * 2.7);
        } else if (item.tile === 10) {
          // 3x4 Blue-Roof House
          this.drawSprite(0, 8, 3, 4, dx - T * 0.9, dy - T * 1.65, T * 2.8, T * 2.7);
        } else if (item.tile === 11) {
          // 6x4 Prof. Oak's Lab (spans ax-2..ax+2 -> 4.6 tiles wide x 2.8 tiles tall)
          this.drawSprite(4, 8, 6, 4, dx - T * 1.8, dy - T * 1.75, T * 4.6, T * 2.8);
        }
      } else if (item.kind === 'player') {
        const px = this.renderX * T - camX;
        const py = this.renderY * T - camY;
        const isMoving = Math.hypot(state.world.x - this.renderX, state.world.y - this.renderY) > 0.06;

        // Soft shadow under Brendan
        ctx.fillStyle = 'rgba(0,0,0,0.32)';
        ctx.beginPath();
        ctx.ellipse(Math.round(px + T / 2), Math.round(py + T - 3), 8, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();

        if (this.trainerLoaded) {
          const dirRow = { down: 0, up: 1, left: 2, right: 3 }[state.world.dir || 'down'] ?? 0;
          const frameCol = isMoving ? [1, 0, 2, 0][this.stepFrame % 4] : 0;
          ctx.drawImage(
            this.trainerSheet,
            frameCol * 20, dirRow * 24, 20, 24,
            Math.round(px + 2), Math.round(py - 8), 24, 30
          );
        }

        // Tall-grass lower leaf overlay when standing inside tall grass (classic GBA touch!)
        if (this.getTile(state.world.x, state.world.y) === 2) {
          ctx.drawImage(
            this.tileset,
            4 * 16, 8, 16, 8,
            Math.round(px), Math.round(py + T * 0.52), T, Math.round(T * 0.48)
          );
        }
      }
    }
  }
}
