export class MapEngine {
  constructor(canvas, dataLoader) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.data = dataLoader;
    this.tileSize = 24;
    this.currentMap = null;
    this.animTick = 0;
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
    // 0=grass, 2=tallGrass, 3=path, 7=warp are walkable; 1=tree, 4=water, 5=pokecenter, 6=gym solid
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

    // Check warp
    const warp = (this.currentMap.warps || []).find(w => w.x === nx && w.y === ny);
    if (warp) {
      return { moved: true, warp };
    }

    // Tall grass check
    if (tile === 2) {
      return { moved: true, inTallGrass: true };
    }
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

  render(state) {
    if (!this.currentMap) return;
    this.animTick++;
    const ctx = this.ctx;
    const T = this.tileSize;
    const theme = this.currentMap.theme || { grass: '#58a55c', tallGrass: '#2d6a3e', path: '#d9c29c', tree: '#1e4d2b' };

    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        const tile = this.currentMap.tiles[y][x];
        const px = x * T;
        const py = y * T;

        // Base grass
        ctx.fillStyle = theme.grass;
        ctx.fillRect(px, py, T, T);

        if (tile === 0) {
          // Subtle pixel grass flecks
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(px + 4, py + 6, 2, 2);
          ctx.fillRect(px + 16, py + 15, 2, 2);
        } else if (tile === 1) {
          // Pixel Tree
          ctx.fillStyle = '#5c3a21';
          ctx.fillRect(px + 9, py + 16, 6, 7);
          ctx.fillStyle = theme.tree;
          ctx.fillRect(px + 3, py + 4, 18, 14);
          ctx.fillRect(px + 6, py + 1, 12, 4);
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(px + 6, py + 4, 6, 4);
        } else if (tile === 2) {
          // Tall Grass (animated slight sway)
          ctx.fillStyle = theme.tallGrass;
          ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
          const sway = (this.animTick >> 2) % 2;
          ctx.fillStyle = '#48a85a';
          for (let i = 3; i < T - 3; i += 6) {
            ctx.fillRect(px + i + sway, py + 4, 2, 7);
            ctx.fillRect(px + i + (1 - sway), py + 13, 2, 7);
          }
        } else if (tile === 3) {
          // Dirt/Sand Path
          ctx.fillStyle = theme.path;
          ctx.fillRect(px, py, T, T);
          ctx.fillStyle = 'rgba(0,0,0,0.08)';
          ctx.fillRect(px + 5, py + 5, 3, 2);
          ctx.fillRect(px + 14, py + 16, 3, 2);
        } else if (tile === 4) {
          // Animated Water
          ctx.fillStyle = '#3b82f6';
          ctx.fillRect(px, py, T, T);
          ctx.fillStyle = '#93c5fd';
          const wave = (this.animTick >> 2) % 4;
          ctx.fillRect(px + 3 + wave, py + 7, 7, 2);
          ctx.fillRect(px + 11 - wave, py + 16, 7, 2);
        } else if (tile === 5) {
          // Pokémon Center (Red roof + white walls + P sign)
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(px + 1, py + 2, T - 2, 10);
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(px + 2, py + 12, T - 4, 11);
          ctx.fillStyle = '#dc2626';
          ctx.fillRect(px + 9, py + 5, 6, 4);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(px + 9, py + 16, 6, 7);
        } else if (tile === 6) {
          // Gym Building (Gold/Purple roof)
          ctx.fillStyle = '#eab308';
          ctx.fillRect(px + 1, py + 2, T - 2, 10);
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(px + 2, py + 12, T - 4, 11);
          ctx.fillStyle = '#7e22ce';
          ctx.fillRect(px + 9, py + 16, 6, 7);
        } else if (tile === 7) {
          // Warp portal
          ctx.fillStyle = theme.path;
          ctx.fillRect(px, py, T, T);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(px + 8, py + 8, 8, 8);
        }
      }
    }

    // Draw Pixel-Art Trainer Sprite
    this.drawTrainer(ctx, state.world.x * T, state.world.y * T, state.world.dir);
  }

  drawTrainer(ctx, px, py, dir) {
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(px + 5, py + 19, 14, 4);
    // Shoes/legs
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(px + 7, py + 17, 4, 4);
    ctx.fillRect(px + 13, py + 17, 4, 4);
    // Jacket (blue)
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(px + 6, py + 11, 12, 7);
    // Face
    ctx.fillStyle = '#fed7aa';
    ctx.fillRect(px + 7, py + 6, 10, 6);
    // Red Cap
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(px + 6, py + 3, 12, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px + 10, py + 4, 4, 2);
    // Eyes based on direction
    ctx.fillStyle = '#0f172a';
    if (dir === 'down') {
      ctx.fillRect(px + 9, py + 8, 2, 2);
      ctx.fillRect(px + 13, py + 8, 2, 2);
    } else if (dir === 'left') {
      ctx.fillRect(px + 8, py + 8, 2, 2);
    } else if (dir === 'right') {
      ctx.fillRect(px + 14, py + 8, 2, 2);
    }
  }
}
