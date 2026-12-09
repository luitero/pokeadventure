export class MapEngine {
  constructor(canvas, dataLoader) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.data = dataLoader;

    // GBA zoomed camera: 32px per tile -> 12x9 visible tiles on 384x288 canvas
    this.tileSize = 32;
    this.currentMap = null;
    this.animTick = 0;
    this.stepFrame = 0;

    // Load real Pokémon Emerald tileset (256x128, 16x16 tiles)
    this.tileset = new Image();
    this.tilesetLoaded = false;
    this.tileset.onload = () => { this.tilesetLoaded = true; };
    this.tileset.src = './assets/tilesets/hoenn_tileset.png';

    // Load real GBA Brendan sprite sheet (60x96 -> 3 frames x 4 directions, 20x24 per frame)
    this.trainerSheet = new Image();
    this.trainerLoaded = false;
    this.trainerSheet.onload = () => { this.trainerLoaded = true; };
    this.trainerSheet.src = './assets/sprites/characters/brendan.png';
  }

  async setMap(mapId, state, customSpawn = null) {
    this.currentMap = await this.data.loadMap(mapId);
    const { region } = this.data.getMapMeta(mapId);
    state.world.regionId = region.id;
    state.world.mapId = mapId;
    if (customSpawn) {
      state.world.x = customSpawn.x;
      state.world.y = customSpawn.y;
    } else if (this.currentMap.spawn) {
      state.world.x = this.currentMap.spawn.x;
      state.world.y = this.currentMap.spawn.y;
    }
    this.render(state);
  }

  getTile(x, y) {
    if (!this.currentMap) return 1;
    if (y < 0 || y >= this.currentMap.height || x < 0 || x >= this.currentMap.width) return 1;
    return this.currentMap.tiles[y][x];
  }

  isWalkable(tile) {
    return tile === 0 || tile === 2 || tile === 3 || tile === 7;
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
    return null;
  }

  findNearestTallGrass(state) {
    if (!this.currentMap) return null;
    let best = null;
    let bestDist = 9999;
    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        if (this.currentMap.tiles[y][x] === 2) {
          const d = Math.abs(x - state.world.x) + Math.abs(y - state.world.y);
          if (d < bestDist) {
            bestDist = d;
            best = { x, y };
          }
        }
      }
    }
    return best;
  }

  drawTile(sx, sy, sw, sh, dx, dy, dw, dh) {
    this.ctx.drawImage(this.tileset, sx * 16, sy * 16, sw * 16, sh * 16, dx, dy, dw, dh);
  }

  render(state) {
    if (!this.currentMap) return;
    this.animTick++;

    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    const T = this.tileSize;
    const mapW = this.currentMap.width * T;
    const mapH = this.currentMap.height * T;

    // Camera centered on player, clamped to map bounds
    let camX = Math.floor(state.world.x * T + T / 2 - this.canvas.width / 2);
    let camY = Math.floor(state.world.y * T + T / 2 - this.canvas.height / 2);
    camX = Math.max(0, Math.min(Math.max(0, mapW - this.canvas.width), camX));
    camY = Math.max(0, Math.min(Math.max(0, mapH - this.canvas.height), camY));

    ctx.fillStyle = '#183828';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    if (!this.tilesetLoaded) {
      ctx.fillStyle = '#68b860';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }

    const buildings = [];

    // PASS 1: Ground layer (grass, flowers, tall grass, path, water)
    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        const tile = this.currentMap.tiles[y][x];
        const dx = x * T - camX;
        const dy = y * T - camY;
        if (dx + T < 0 || dy + T < 0 || dx > this.canvas.width || dy > this.canvas.height) {
          if (tile === 5 || tile === 6) buildings.push({ tile, x, y });
          continue;
        }

        // Base Hoenn grass
        const gCol = ((x + y) % 2 === 0) ? 0 : 1;
        this.drawTile(gCol, 0, 1, 1, dx, dy, T, T);

        if (tile === 0) {
          if ((x * 7 + y * 13) % 17 === 0) {
            this.drawTile(2, 0, 1, 1, dx, dy, T, T); // Hoenn flowers
          }
        } else if (tile === 2) {
          this.drawTile(3, 0, 1, 1, dx, dy, T, T); // Tall grass
        } else if (tile === 3 || tile === 7) {
          // Auto-tiled 3x3 Hoenn path
          const up = this.getTile(x, y - 1) === 3 || this.getTile(x, y - 1) === 7;
          const dn = this.getTile(x, y + 1) === 3 || this.getTile(x, y + 1) === 7;
          const lt = this.getTile(x - 1, y) === 3 || this.getTile(x - 1, y) === 7;
          const rt = this.getTile(x + 1, y) === 3 || this.getTile(x + 1, y) === 7;
          const px = !lt ? 0 : (!rt ? 2 : 1);
          const py = !up ? 1 : (!dn ? 3 : 2);
          this.drawTile(px, py, 1, 1, dx, dy, T, T);

          if (tile === 7) {
            ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
            ctx.fillRect(dx + 10, dy + 10, 12, 12);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(dx + 13, dy + 13, 6, 6);
          }
        } else if (tile === 4) {
          this.drawTile(4, 0, 1, 1, dx, dy, T, T); // Water
          // Subtle shoreline edge
          ctx.fillStyle = '#e8d098';
          if (this.getTile(x, y - 1) !== 4) ctx.fillRect(dx, dy, T, 3);
          if (this.getTile(x, y + 1) !== 4) ctx.fillRect(dx, dy + T - 3, T, 3);
          if (this.getTile(x - 1, y) !== 4) ctx.fillRect(dx, dy, 3, T);
          if (this.getTile(x + 1, y) !== 4) ctx.fillRect(dx + T - 3, dy, 3, T);
        } else if (tile === 1) {
          // Lush Hoenn tree (scaled cleanly from 2x2 tile)
          this.drawTile(4, 1, 2, 2, dx - 4, dy - 10, T + 8, T + 10);
        } else if (tile === 5 || tile === 6) {
          buildings.push({ tile, x, y });
        }
      }
    }

    // PASS 2: Multi-tile Buildings (Pokémon Center & Gym)
    for (const b of buildings) {
      const dx = b.x * T - camX;
      const dy = b.y * T - camY;
      if (b.tile === 5) {
        // 4x4 Pokémon Center anchored nicely above its door tile
        this.drawTile(0, 4, 4, 4, dx - Math.floor(T * 0.9), dy - Math.floor(T * 1.6), Math.floor(T * 2.8), Math.floor(T * 2.6));
      } else if (b.tile === 6) {
        // 5x3 Pokémon Gym anchored above its entrance tile
        this.drawTile(5, 4, 5, 3, dx - Math.floor(T * 1.1), dy - Math.floor(T * 1.3), Math.floor(T * 3.2), Math.floor(T * 2.3));
      }
    }

    // PASS 3: GBA Trainer (Brendan)
    const tx = state.world.x * T - camX;
    const ty = state.world.y * T - camY;

    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(tx + T / 2, ty + T - 4, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    if (this.trainerLoaded) {
      const dirRow = { down: 0, up: 1, left: 2, right: 3 }[state.world.dir || 'down'] ?? 0;
      const frameCol = [0, 1, 0, 2][this.stepFrame % 4];
      // Upscale 20x24 cleanly to 30x36 so Brendan matches GBA proportions
      ctx.drawImage(
        this.trainerSheet,
        frameCol * 20, dirRow * 24, 20, 24,
        tx + 1, ty - 8, 30, 36
      );
    }
  }
}
