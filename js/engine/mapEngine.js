export class MapEngine {
  constructor(canvas, dataLoader) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.data = dataLoader;

    // Crisp GBA zoom: 28px per tile
    this.tileSize = 28;
    this.currentMap = null;
    this.lastState = null;

    this.renderX = 9;
    this.renderY = 7;
    this.stepFrame = 0;
    this.animStart = performance.now();

    const assetVer = 'v11';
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

    this.npcSheet = new Image();
    this.npcLoaded = false;
    this.npcSheet.onload = () => {
      this.npcLoaded = true;
      if (this.lastState) this.render(this.lastState);
    };
    this.npcSheet.src = `./assets/sprites/characters/npcs.png?${assetVer}`;

    // Cache for loaded interior room background images
    this.bgCache = new Map();
  }

  getBgImage(src) {
    if (!src) return null;
    if (!this.bgCache.has(src)) {
      const img = new Image();
      const entry = { img, loaded: false };
      img.onload = () => {
        entry.loaded = true;
        if (this.lastState) this.render(this.lastState);
      };
      img.src = `${src}?v11`;
      this.bgCache.set(src, entry);
    }
    return this.bgCache.get(src);
  }

  async setMap(mapId, state, customSpawn = null) {
    this.currentMap = await this.data.loadMap(mapId);
    if (!this.currentMap.isInterior) {
      const { region } = this.data.getMapMeta(mapId);
      state.world.regionId = region.id;
    }
    state.world.mapId = mapId;
    if (this.currentMap.bgImage) this.getBgImage(this.currentMap.bgImage);

    let sx = customSpawn ? customSpawn.x : (this.currentMap.spawn?.x ?? 7);
    let sy = customSpawn ? customSpawn.y : (this.currentMap.spawn?.y ?? 7);

    if (
      sx < 0 || sy < 0 ||
      sx >= this.currentMap.width || sy >= this.currentMap.height ||
      !this.isWalkable(this.getTile(sx, sy)) ||
      this.getNpcAt(sx, sy)
    ) {
      sx = this.currentMap.spawn?.x ?? 7;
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

  getNpcAt(x, y) {
    if (!this.currentMap || !this.currentMap.npcs) return null;
    return this.currentMap.npcs.find(n => n.x === x && n.y === y) || null;
  }

  getSignAt(x, y) {
    if (!this.currentMap || !this.currentMap.signs) return null;
    return this.currentMap.signs.find(s => s.x === x && s.y === y) || null;
  }

  isWalkable(tile) {
    if (this.currentMap?.isInterior) {
      return tile === 0 || tile === 7;
    }
    // Exterior walkable: grass(0), tallGrass(2), path(3), warp(7), cobble(13), flowers(15), bridges(25,26)
    return tile === 0 || tile === 2 || tile === 3 || tile === 7 || tile === 13 || tile === 15 || tile === 25 || tile === 26;
  }

  getFacingCoords(state) {
    let tx = state.world.x;
    let ty = state.world.y;
    if (state.world.dir === 'up') ty--;
    else if (state.world.dir === 'down') ty++;
    else if (state.world.dir === 'left') tx--;
    else if (state.world.dir === 'right') tx++;
    return { x: tx, y: ty };
  }

  // Check if an NPC is directly ahead OR behind a reception counter (interactX/interactY)
  findInteractableAt(state, tx, ty) {
    if (!this.currentMap) return null;

    // 1. Direct NPC at (tx, ty)
    const directNpc = this.getNpcAt(tx, ty);
    if (directNpc) return { type: 'npc', npc: directNpc };

    // 2. Counter NPC (e.g., Nurse Joy behind counter when player stands at interactX, interactY)
    if (this.currentMap.npcs) {
      const counterNpc = this.currentMap.npcs.find(
        n => n.interactX !== undefined && n.interactY !== undefined &&
             Math.abs(state.world.x - n.interactX) <= 1 && state.world.y === n.interactY &&
             (tx === n.x || Math.abs(tx - n.x) <= 1) && ty < state.world.y
      ) || this.currentMap.npcs.find(
        n => n.interactX !== undefined && n.interactY !== undefined &&
             state.world.x === n.interactX && state.world.y === n.interactY
      );
      if (counterNpc && (
        (tx === counterNpc.x && Math.abs(ty - counterNpc.y) <= 2) ||
        (ty === counterNpc.y && Math.abs(tx - counterNpc.x) <= 2)
      )) {
        return { type: 'npc', npc: counterNpc };
      }
    }

    // 3. Sign / Mailbox / Gym Sign / TV / PC at (tx, ty)
    const sign = this.getSignAt(tx, ty);
    if (sign) return { type: 'sign', sign };

    const tile = this.getTile(tx, ty);
    if (!this.currentMap.isInterior) {
      if (tile === 17) return { type: 'sign', sign: { title: 'CARTEL', text: `Estás en ${this.currentMap.name}.` } };
      if (tile === 18) return { type: 'sign', sign: { title: 'BUZÓN', text: 'Un buzón limpio y bien cuidado.' } };
      if (tile === 20) return { type: 'sign', sign: { title: 'GIMNASIO POKÉMON', text: '¡Gimnasio oficial de la Liga Pokémon! Entra para desafiar al Líder.' } };
      if (tile === 10) return { type: 'sign', sign: { title: 'PUERTA CERRADA', text: 'No hay nadie en casa ahora mismo.' } };
    }
    return null;
  }

  // Returns nearest interactable (facing first, then adjacent) for the floating GBA hint button!
  getNearbyInteractable(state) {
    if (!this.currentMap) return null;
    const f = this.getFacingCoords(state);
    const facing = this.findInteractableAt(state, f.x, f.y);
    if (facing) return facing;

    // Also check if standing on a counter interact spot
    if (this.currentMap.npcs) {
      const counterNpc = this.currentMap.npcs.find(
        n => n.interactX !== undefined && state.world.x === n.interactX && state.world.y === n.interactY
      );
      if (counterNpc) return { type: 'npc', npc: counterNpc };
    }

    // Check all 4 neighbors so player sees the hint as soon as they walk next to a sign or NPC!
    for (const [dx, dy] of [[0,-1],[0,1],[-1,0],[1,0]]) {
      const hit = this.findInteractableAt(state, state.world.x + dx, state.world.y + dy);
      if (hit) return hit;
    }
    return null;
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

    // Exterior doors -> enter real GBA interiors!
    if (!this.currentMap.isInterior) {
      const doorMap = { 5: 'int_pokecenter', 6: 'int_gym', 8: 'int_house', 9: 'int_mart', 11: 'int_lab' };
      if (doorMap[tile]) {
        return {
          moved: false,
          enterInterior: {
            toMap: doorMap[tile],
            returnPos: { mapId: state.world.mapId, x: state.world.x, y: state.world.y }
          }
        };
      }
    }

    // Check NPC or Sign directly ahead -> open GBA dialogue naturally!
    const inter = this.findInteractableAt(state, nx, ny);
    if (inter) {
      return { moved: false, interactable: inter };
    }

    if (!this.isWalkable(tile)) return { moved: false };

    state.world.x = nx;
    state.world.y = ny;
    this.stepFrame = (this.stepFrame + 1) % 4;

    const warp = (this.currentMap.warps || []).find(w => w.x === nx && w.y === ny);
    if (warp) return { moved: true, warp };
    if (!this.currentMap.isInterior && tile === 2) return { moved: true, inTallGrass: true };
    return { moved: true, inTallGrass: false };
  }

  interactFacing(state) {
    return this.getNearbyInteractable(state);
  }

  findNextStepToTallGrass(state) {
    if (!this.currentMap || this.currentMap.isInterior) return null;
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
        if (!this.isWalkable(t) || t === 7 || this.getNpcAt(nx, ny)) continue;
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

  drawNpc(npc, dx, dy, T, bob) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(Math.round(dx + T / 2), Math.round(dy + T - 3), 8, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (this.npcLoaded) {
      const idx = npc.sprite ?? 0;
      ctx.drawImage(
        this.npcSheet,
        idx * 20, 0, 20, 24,
        Math.round(dx + 2), Math.round(dy - 8 + bob), 24, 30
      );
    }
  }

  drawPlayer(state, px, py, T) {
    const ctx = this.ctx;
    const isMoving = Math.hypot(state.world.x - this.renderX, state.world.y - this.renderY) > 0.06;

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

    if (!this.currentMap.isInterior && this.getTile(state.world.x, state.world.y) === 2) {
      ctx.drawImage(
        this.tileset,
        4 * 16, 8, 16, 8,
        Math.round(px), Math.round(py + T * 0.52), T, Math.round(T * 0.48)
      );
    }
  }

  render(state) {
    if (!this.currentMap) return;
    this.lastState = state;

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
    const now = performance.now() - this.animStart;
    const animFrame = Math.floor(now / 520) % 2;
    const pulse = 0.6 + 0.4 * Math.sin(now / 260);
    const npcBob = Math.sin(now / 420) > 0.6 ? -1 : 0;

    // ===== INTERIOR RENDERER =====
    if (this.currentMap.isInterior) {
      const mapW = this.currentMap.width * T;
      const mapH = this.currentMap.height * T;
      let camX = mapW <= this.canvas.width
        ? -Math.floor((this.canvas.width - mapW) / 2)
        : Math.max(0, Math.min(mapW - this.canvas.width, Math.round(this.renderX * T + T / 2 - this.canvas.width / 2)));
      let camY = mapH <= this.canvas.height
        ? -Math.floor((this.canvas.height - mapH) / 2)
        : Math.max(0, Math.min(mapH - this.canvas.height, Math.round(this.renderY * T + T / 2 - this.canvas.height / 2)));

      ctx.fillStyle = '#11111b';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

      const bg = this.getBgImage(this.currentMap.bgImage);
      if (bg && bg.loaded) {
        ctx.drawImage(bg.img, -camX, -camY, mapW, mapH);
      }

      // Subtle animated exit indicator on interior exit mats (tile 7)
      for (const wp of (this.currentMap.warps || [])) {
        const dx = wp.x * T - camX;
        const dy = wp.y * T - camY;
        ctx.fillStyle = `rgba(250, 204, 21, ${(pulse * 0.85).toFixed(2)})`;
        ctx.beginPath();
        const cx = dx + T / 2;
        const cy = dy + T / 2 + 2;
        ctx.moveTo(cx, cy + 5); ctx.lineTo(cx + 6, cy - 3); ctx.lineTo(cx - 6, cy - 3);
        ctx.closePath();
        ctx.fill();
      }

      // Y-sort NPCs and Player inside room
      const actors = [];
      for (const n of (this.currentMap.npcs || [])) {
        actors.push({ sortY: n.y, kind: 'npc', npc: n });
      }
      actors.push({ sortY: this.renderY + 0.05, kind: 'player' });
      actors.sort((a, b) => a.sortY - b.sortY);

      for (const a of actors) {
        if (a.kind === 'npc') {
          this.drawNpc(a.npc, a.npc.x * T - camX, a.npc.y * T - camY, T, npcBob);
        } else {
          this.drawPlayer(state, this.renderX * T - camX, this.renderY * T - camY, T);
        }
      }
      return;
    }

    // ===== EXTERIOR RENDERER =====
    const mapW = this.currentMap.width * T;
    const mapH = this.currentMap.height * T;
    let camX = Math.round(this.renderX * T + T / 2 - this.canvas.width / 2);
    let camY = Math.round(this.renderY * T + T / 2 - this.canvas.height / 2);
    camX = Math.max(0, Math.min(Math.max(0, mapW - this.canvas.width), camX));
    camY = Math.max(0, Math.min(Math.max(0, mapH - this.canvas.height), camY));

    ctx.fillStyle = '#1d4d34';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    if (!this.tilesetLoaded) {
      ctx.fillStyle = '#4ea86d';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }

    const drawables = [];
    const isPathLike = (t) => t === 3 || t === 7;

    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        const tile = this.currentMap.tiles[y][x];
        const dx = x * T - camX;
        const dy = y * T - camY;

        if ([5, 6, 8, 9, 10, 11, 22, 23].includes(tile)) {
          drawables.push({ sortY: y + 0.25, kind: 'building', tile, x, y });
        }

        if (dx + T * 2 < 0 || dy + T * 2 < 0 || dx - T > this.canvas.width || dy - T > this.canvas.height) {
          continue;
        }

        const gCol = ((x + y) % 2 === 0) ? 0 : 1;
        this.drawSprite(gCol, 0, 1, 1, dx, dy, T, T);

        if (tile === 13) {
          this.drawSprite(11, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 15) {
          this.drawSprite(animFrame === 0 ? 2 : 3, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 2) {
          this.drawSprite(4, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 3 || tile === 7) {
          const up = isPathLike(this.getTile(x, y - 1));
          const dn = isPathLike(this.getTile(x, y + 1));
          const lt = isPathLike(this.getTile(x - 1, y));
          const rt = isPathLike(this.getTile(x + 1, y));
          const px = !lt ? 0 : (!rt ? 2 : 1);
          const py = !up ? 1 : (!dn ? 3 : 2);
          this.drawSprite(px, py, 1, 1, dx, dy, T, T);

          if (tile === 7) {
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
        } else if (tile === 4 || tile === 25 || tile === 26) {
          // Animated shimmering water underneath bridges & piers too!
          this.drawSprite(animFrame === 0 ? 5 : 6, 0, 1, 1, dx, dy, T, T);
          if (tile === 4) {
            ctx.fillStyle = '#e8d098';
            const isW = (t) => t === 4 || t === 25 || t === 26;
            if (!isW(this.getTile(x, y - 1))) ctx.fillRect(dx, dy, T, 3);
            if (!isW(this.getTile(x, y + 1))) ctx.fillRect(dx, dy + T - 2, T, 2);
            if (!isW(this.getTile(x - 1, y))) ctx.fillRect(dx, dy, 3, T);
            if (!isW(this.getTile(x + 1, y))) ctx.fillRect(dx + T - 3, dy, 3, T);
          } else if (tile === 25) {
            this.drawSprite(14, 0, 1, 1, dx, dy, T, T); // Horizontal wooden bridge
          } else if (tile === 26) {
            this.drawSprite(15, 0, 1, 1, dx, dy, T, T); // Vertical wooden pier/bridge
          }
        } else if (tile === 12) {
          this.drawSprite(10, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 16) {
          this.drawSprite(7, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 17) {
          this.drawSprite(8, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 18) {
          this.drawSprite(9, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 27) {
          this.drawSprite(16, 0, 1, 1, dx, dy, T, T); // Driftwood / Forest log
        } else if (tile === 28) {
          this.drawSprite(17, 0, 1, 1, dx, dy, T, T); // Rock boulder
        } else if (tile === 1) {
          drawables.push({ sortY: y + 0.1, kind: 'pine', x, y });
        } else if (tile === 14) {
          drawables.push({ sortY: y + 0.15, kind: 'lush', x, y });
        } else if (tile === 24) {
          drawables.push({ sortY: y + 0.18, kind: 'palm', x, y });
        } else if (tile === 19) {
          drawables.push({ sortY: y + 0.2, kind: 'lamp', x, y });
        } else if (tile === 20) {
          drawables.push({ sortY: y + 0.2, kind: 'gymsign', x, y });
        }
      }
    }

    for (const n of (this.currentMap.npcs || [])) {
      drawables.push({ sortY: n.y + 0.3, kind: 'npc', npc: n });
    }
    drawables.push({ sortY: this.renderY + 0.35, kind: 'player' });
    drawables.sort((a, b) => a.sortY - b.sortY);

    for (const item of drawables) {
      if (item.kind === 'pine') {
        this.drawSprite(3, 1, 2, 2, item.x * T - camX - 5, item.y * T - camY - 10, T + 10, T + 12);
      } else if (item.kind === 'lush') {
        this.drawSprite(5, 1, 3, 3, item.x * T - camX - 9, item.y * T - camY - 16, T + 18, T + 18);
      } else if (item.kind === 'palm') {
        this.drawSprite(14, 1, 2, 2, item.x * T - camX - 8, item.y * T - camY - 16, T + 16, T + 18);
      } else if (item.kind === 'lamp') {
        this.drawSprite(13, 0, 1, 2, item.x * T - camX + 2, item.y * T - camY - T + 2, T - 4, T * 2 - 4);
      } else if (item.kind === 'gymsign') {
        this.drawSprite(12, 0, 1, 2, item.x * T - camX + 2, item.y * T - camY - T + 6, T - 4, T * 2 - 8);
      } else if (item.kind === 'building') {
        const dx = item.x * T - camX;
        const dy = item.y * T - camY;
        if (item.tile === 5) {
          // 4x4 Pokémon Center
          this.drawSprite(0, 4, 4, 4, dx - T * 1.0, dy - T * 1.7, T * 3.0, T * 2.75);
        } else if (item.tile === 9) {
          // 4x4 Poké Mart
          this.drawSprite(4, 4, 4, 4, dx - T * 1.0, dy - T * 1.7, T * 3.0, T * 2.75);
        } else if (item.tile === 6) {
          // 5x4 GRAND POKÉMON GYM (imposing 4.6x3.5 tiles!)
          this.drawSprite(8, 4, 5, 4, dx - T * 1.8, dy - T * 2.45, T * 4.6, T * 3.5);
        } else if (item.tile === 8) {
          // 3x4 Red-Roof House
          this.drawSprite(13, 4, 3, 4, dx - T * 0.9, dy - T * 1.65, T * 2.8, T * 2.7);
        } else if (item.tile === 10) {
          // 3x4 Blue-Roof House
          this.drawSprite(16, 4, 3, 4, dx - T * 0.9, dy - T * 1.65, T * 2.8, T * 2.7);
        } else if (item.tile === 11) {
          // 6x4 Prof. Oak's Lab
          this.drawSprite(0, 8, 6, 4, dx - T * 1.8, dy - T * 1.75, T * 4.6, T * 2.8);
        } else if (item.tile === 22) {
          // 3x3 Blooming Red Flower Garden Planter
          this.drawSprite(8, 1, 3, 3, dx - T * 0.9, dy - T * 1.2, T * 2.8, T * 2.25);
        } else if (item.tile === 23) {
          // 3x4 Blue-White Market Stall Tent
          this.drawSprite(7, 8, 3, 4, dx - T * 0.2, dy - T * 1.5, T * 2.2, T * 2.5);
        }
      } else if (item.kind === 'npc') {
        this.drawNpc(item.npc, item.npc.x * T - camX, item.npc.y * T - camY, T, npcBob);
      } else if (item.kind === 'player') {
        this.drawPlayer(state, this.renderX * T - camX, this.renderY * T - camY, T);
      }
    }
  }
}
