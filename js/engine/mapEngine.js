export class MapEngine {
  constructor(canvas, dataLoader) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.data = dataLoader;

    // EXACT 2x integer GBA scale: 1 native 16x16 tile = 32x32 px on 416x320 canvas (13x10 crisp tiles!)
    this.tileSize = 32;
    this.currentMap = null;
    this.lastState = null;

    this.renderX = 11;
    this.renderY = 8;
    this.stepFrame = 0;
    this.animStart = performance.now();

    const v = 'v12';
    this.tileset = new Image();
    this.tilesetLoaded = false;
    this.tileset.onload = () => {
      this.tilesetLoaded = true;
      if (this.lastState) this.render(this.lastState);
    };
    this.tileset.src = `./assets/tilesets/hoenn_tileset.png?${v}`;

    // 3 Playable Protagonists: Bruno (Emerald 60x96), Rizzo (B2W2 256x256), Nanci (B2W2 256x256)
    this.protagSheets = {};
    for (const [key, src] of [
      ['brendan', `./assets/sprites/characters/brendan.png?${v}`],
      ['nate',    `./assets/sprites/characters/protag_nate.png?${v}`],
      ['rosa',    `./assets/sprites/characters/protag_rosa.png?${v}`],
    ]) {
      const img = new Image();
      const entry = { img, loaded: false };
      img.onload = () => { entry.loaded = true; if (this.lastState) this.render(this.lastState); };
      img.src = src;
      this.protagSheets[key] = entry;
    }

    // 16 Official OW Pack NPCs x 4 directions (1024 x 256, 64x64 cells)
    this.npcSheet = new Image();
    this.npcLoaded = false;
    this.npcSheet.onload = () => {
      this.npcLoaded = true;
      if (this.lastState) this.render(this.lastState);
    };
    this.npcSheet.src = `./assets/sprites/characters/npcs.png?${v}`;

    this.bgCache = new Map();
  }

  getBgImage(src) {
    if (!src) return null;
    if (!this.bgCache.has(src)) {
      const img = new Image();
      const entry = { img, loaded: false };
      img.onload = () => { entry.loaded = true; if (this.lastState) this.render(this.lastState); };
      img.src = `${src}?v12`;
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

    let sx = customSpawn ? customSpawn.x : (this.currentMap.spawn?.x ?? 9);
    let sy = customSpawn ? customSpawn.y : (this.currentMap.spawn?.y ?? 8);

    if (
      sx < 0 || sy < 0 ||
      sx >= this.currentMap.width || sy >= this.currentMap.height ||
      !this.isWalkable(this.getTile(sx, sy)) ||
      this.getNpcAt(sx, sy)
    ) {
      sx = this.currentMap.spawn?.x ?? 9;
      sy = this.currentMap.spawn?.y ?? 8;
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
    // Exterior & Cave walkable tiles:
    // grass(0), tallGrass(2), path(3), warp(7), cobble(13), flowers(15),
    // bridges(25,26), dirtStairs(39), caveFloor(40), caveSafePath(43)
    return tile === 0 || tile === 2 || tile === 3 || tile === 7 || tile === 13 ||
           tile === 15 || tile === 25 || tile === 26 || tile === 39 || tile === 40 || tile === 43;
  }

  isEncounterTile(tile) {
    if (this.currentMap?.isInterior) return false;
    return tile === 2 || (this.currentMap?.isCave && tile === 40);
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

  turnNpcTowardPlayer(npc, state) {
    if (!npc) return;
    const dx = state.world.x - npc.x;
    const dy = state.world.y - npc.y;
    if (Math.abs(dx) > Math.abs(dy)) npc.dir = dx > 0 ? 'right' : 'left';
    else npc.dir = dy > 0 ? 'down' : 'up';
  }

  findInteractableAt(state, tx, ty) {
    if (!this.currentMap) return null;

    const directNpc = this.getNpcAt(tx, ty);
    if (directNpc) return { type: 'npc', npc: directNpc };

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

    const sign = this.getSignAt(tx, ty);
    if (sign) return { type: 'sign', sign };

    const tile = this.getTile(tx, ty);
    if (!this.currentMap.isInterior) {
      if (tile === 17) return { type: 'sign', sign: { title: 'CARTEL', text: `Estás en ${this.currentMap.name}.` } };
      if (tile === 18) return { type: 'sign', sign: { title: 'BUZÓN', text: 'Un buzón limpio y bien cuidado.' } };
      if (tile === 20) return { type: 'sign', sign: { title: 'GIMNASIO POKÉMON', text: '¡Gimnasio oficial de la Liga Pokémon! Entra para desafiar al Líder.' } };
      if (tile === 10) return { type: 'sign', sign: { title: 'PUERTA CERRADA', text: 'No hay nadie en casa ahora mismo.' } };
      if (tile === 42) return { type: 'sign', sign: { title: 'CRISTAL LUNAR', text: 'Un cristal del Monte Moon que emite un destello azulado.' } };
    }
    return null;
  }

  getNearbyInteractable(state) {
    if (!this.currentMap) return null;
    const f = this.getFacingCoords(state);
    const facing = this.findInteractableAt(state, f.x, f.y);
    if (facing) return facing;

    if (this.currentMap.npcs) {
      const counterNpc = this.currentMap.npcs.find(
        n => n.interactX !== undefined && state.world.x === n.interactX && state.world.y === n.interactY
      );
      if (counterNpc) return { type: 'npc', npc: counterNpc };
    }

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

    // Exterior building doors -> enter real GBA interiors OR cave map!
    if (!this.currentMap.isInterior) {
      if (tile === 32) {
        return {
          moved: true,
          warp: { toMap: 'kanto_mtmoon', toX: 10, toY: 14 }
        };
      }
      const doorMap = {
        5: 'int_pokecenter',
        6: 'int_gym',
        8: 'int_house',
        9: 'int_mart',
        11: 'int_lab',
        29: 'int_museum',
        30: 'int_house',
        31: 'int_house'
      };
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

    const inter = this.findInteractableAt(state, nx, ny);
    if (inter) {
      if (inter.type === 'npc') this.turnNpcTowardPlayer(inter.npc, state);
      return { moved: false, interactable: inter };
    }

    if (!this.isWalkable(tile)) return { moved: false };

    state.world.x = nx;
    state.world.y = ny;
    this.stepFrame = (this.stepFrame + 1) % 4;

    const warp = (this.currentMap.warps || []).find(w => w.x === nx && w.y === ny);
    if (warp) return { moved: true, warp };
    if (this.isEncounterTile(tile)) return { moved: true, inTallGrass: true };
    return { moved: true, inTallGrass: false };
  }

  interactFacing(state) {
    const hit = this.getNearbyInteractable(state);
    if (hit && hit.type === 'npc') this.turnNpcTowardPlayer(hit.npc, state);
    return hit;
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
        if (this.isEncounterTile(t)) return fDir;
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

  drawNpc(npc, dx, dy, T) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(Math.round(dx + T / 2), Math.round(dy + T - 3), 10, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (this.npcLoaded) {
      const idx = npc.sprite ?? 0;
      const dirRow = { down: 0, left: 1, right: 2, up: 3 }[npc.dir || 'down'] ?? 0;
      // Official OW Pack 64x64 cell -> drawn cleanly at 46x46 anchored flush with tile bottom!
      ctx.drawImage(
        this.npcSheet,
        idx * 64, dirRow * 64, 64, 64,
        Math.round(dx - 7), Math.round(dy - 15), 46, 46
      );
    }
  }

  drawPlayer(state, px, py, T) {
    const ctx = this.ctx;
    const isMoving = Math.hypot(state.world.x - this.renderX, state.world.y - this.renderY) > 0.05;

    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(Math.round(px + T / 2), Math.round(py + T - 3), 10, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const skin = state.settings.avatar || 'brendan';
    const sheet = this.protagSheets[skin] || this.protagSheets.brendan;

    if (sheet && sheet.loaded) {
      if (skin === 'brendan') {
        // Native 20x24 -> exact 2x = 40x48 px (body 28x42 fits 32px doorways pixel-perfectly!)
        const dirRow = { down: 0, up: 1, left: 2, right: 3 }[state.world.dir || 'down'] ?? 0;
        const frameCol = isMoving ? [1, 0, 2, 0][this.stepFrame % 4] : 0;
        ctx.drawImage(
          sheet.img,
          frameCol * 20, dirRow * 24, 20, 24,
          Math.round(px - 4), Math.round(py - 16), 40, 48
        );
      } else {
        // B2W2 OW Pack Protagonists (256x256 -> 4 frames x 4 dirs: down, left, right, up)
        const dirRow = { down: 0, left: 1, right: 2, up: 3 }[state.world.dir || 'down'] ?? 0;
        const frameCol = isMoving ? (this.stepFrame % 4) : 0;
        ctx.drawImage(
          sheet.img,
          frameCol * 64, dirRow * 64, 64, 64,
          Math.round(px - 7), Math.round(py - 15), 46, 46
        );
      }
    }

    // Tall-grass lower leaf overlay when standing in tall grass (classic GBA depth!)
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

    // ===== INTERIOR RENDERER (exact 2x GBA scale = 32px per tile!) =====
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

      for (const wp of (this.currentMap.warps || [])) {
        const dx = wp.x * T - camX;
        const dy = wp.y * T - camY;
        ctx.fillStyle = `rgba(250, 204, 21, ${(pulse * 0.85).toFixed(2)})`;
        ctx.beginPath();
        const cx = dx + T / 2;
        const cy = dy + T / 2 + 2;
        ctx.moveTo(cx, cy + 6); ctx.lineTo(cx + 7, cy - 3); ctx.lineTo(cx - 7, cy - 3);
        ctx.closePath();
        ctx.fill();
      }

      const actors = [];
      for (const n of (this.currentMap.npcs || [])) {
        actors.push({ sortY: n.y, kind: 'npc', npc: n });
      }
      actors.push({ sortY: this.renderY + 0.05, kind: 'player' });
      actors.sort((a, b) => a.sortY - b.sortY);

      for (const a of actors) {
        if (a.kind === 'npc') this.drawNpc(a.npc, a.npc.x * T - camX, a.npc.y * T - camY, T);
        else this.drawPlayer(state, this.renderX * T - camX, this.renderY * T - camY, T);
      }
      return;
    }

    // ===== EXTERIOR & CAVE RENDERER (exact 2x = 32px per tile, 1:1 native buildings!) =====
    const mapW = this.currentMap.width * T;
    const mapH = this.currentMap.height * T;
    let camX = Math.round(this.renderX * T + T / 2 - this.canvas.width / 2);
    let camY = Math.round(this.renderY * T + T / 2 - this.canvas.height / 2);
    camX = Math.max(0, Math.min(Math.max(0, mapW - this.canvas.width), camX));
    camY = Math.max(0, Math.min(Math.max(0, mapH - this.canvas.height), camY));

    const isCave = !!this.currentMap.isCave;
    ctx.fillStyle = isCave ? '#2c221e' : '#1d4d34';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    if (!this.tilesetLoaded) {
      ctx.fillStyle = isCave ? '#5e4b40' : '#4ea86d';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }

    const drawables = [];
    const isPathLike = (t) => t === 3 || t === 7;
    const isWaterLike = (t) => t === 4 || t === 25 || t === 26 || t === 35 || t === 36 || t === 37;
    const buildingTiles = new Set([5, 6, 8, 9, 10, 11, 22, 23, 29, 30, 31, 32]);

    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        const tile = this.currentMap.tiles[y][x];
        const dx = x * T - camX;
        const dy = y * T - camY;

        if (buildingTiles.has(tile)) {
          drawables.push({ sortY: y + 0.15, kind: 'building', tile, x, y });
        }

        if (dx + T * 3 < 0 || dy + T * 3 < 0 || dx - T * 2 > this.canvas.width || dy - T * 2 > this.canvas.height) {
          continue;
        }

        // Base ground (cave floor vs Hoenn grass)
        if (isCave) {
          this.drawSprite(21, 0, 1, 1, dx, dy, T, T);
        } else {
          const gCol = ((x + y) % 2 === 0) ? 0 : 1;
          this.drawSprite(gCol, 0, 1, 1, dx, dy, T, T);
        }

        if (tile === 13) {
          this.drawSprite(11, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 15) {
          this.drawSprite(animFrame === 0 ? 2 : 3, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 2) {
          this.drawSprite(4, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 3 || tile === 7) {
          if (isCave && tile === 7) {
            this.drawSprite(9, 13, 1, 1, dx, dy, T, T);
          } else {
            const up = isPathLike(this.getTile(x, y - 1));
            const dn = isPathLike(this.getTile(x, y + 1));
            const lt = isPathLike(this.getTile(x - 1, y));
            const rt = isPathLike(this.getTile(x + 1, y));
            const px = !lt ? 0 : (!rt ? 2 : 1);
            const py = !up ? 1 : (!dn ? 3 : 2);
            this.drawSprite(px, py, 1, 1, dx, dy, T, T);
          }
          if (tile === 7) {
            ctx.fillStyle = `rgba(250, 204, 21, ${pulse.toFixed(2)})`;
            ctx.beginPath();
            const cx = dx + T / 2;
            const cy = dy + T / 2;
            if (y === 0) {
              ctx.moveTo(cx, cy - 8); ctx.lineTo(cx + 8, cy + 4); ctx.lineTo(cx - 8, cy + 4);
            } else {
              ctx.moveTo(cx, cy + 8); ctx.lineTo(cx + 8, cy - 4); ctx.lineTo(cx - 8, cy - 4);
            }
            ctx.closePath();
            ctx.fill();
          }
        } else if (isWaterLike(tile)) {
          this.drawSprite(animFrame === 0 ? 5 : 6, 0, 1, 1, dx, dy, T, T);
          if (tile === 4 || tile === 35 || tile === 36 || tile === 37) {
            ctx.fillStyle = isCave ? '#524036' : '#e8d098';
            if (!isWaterLike(this.getTile(x, y - 1))) ctx.fillRect(dx, dy, T, 3);
            if (!isWaterLike(this.getTile(x, y + 1))) ctx.fillRect(dx, dy + T - 3, T, 3);
            if (!isWaterLike(this.getTile(x - 1, y))) ctx.fillRect(dx, dy, 3, T);
            if (!isWaterLike(this.getTile(x + 1, y))) ctx.fillRect(dx + T - 3, dy, 3, T);
            if (tile === 35) this.drawSprite(18, 0, 1, 1, dx, dy, T, T);
            else if (tile === 36) this.drawSprite(19, 0, 1, 1, dx, dy, T, T);
            else if (tile === 37) this.drawSprite(20, 0, 1, 1, dx, dy, T, T);
          } else if (tile === 25) {
            this.drawSprite(14, 0, 1, 1, dx, dy, T, T);
          } else if (tile === 26) {
            this.drawSprite(15, 0, 1, 1, dx, dy, T, T);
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
          this.drawSprite(16, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 28) {
          this.drawSprite(17, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 38) {
          this.drawSprite(23, 4, 1, 1, dx, dy, T, T); // Mountain dirt cliff
        } else if (tile === 39) {
          this.drawSprite(23, 5, 1, 1, dx, dy, T, T); // Walkable dirt stairs
        } else if (tile === 41) {
          this.drawSprite(22, 0, 1, 1, dx, dy, T, T); // Cave wall
        } else if (tile === 42) {
          // Glowing Moon Crystal with soft pulse aura!
          ctx.fillStyle = `rgba(96, 210, 248, ${(0.18 + 0.14 * pulse).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(dx + T / 2, dy + T / 2, T * 0.65, 0, Math.PI * 2);
          ctx.fill();
          this.drawSprite(23, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 43) {
          this.drawSprite(9, 13, 1, 1, dx, dy, T, T); // Safe cavern trail
        } else if (tile === 44) {
          this.drawSprite(8, 13, 1, 1, dx, dy, T, T); // Lantern fence post
        } else if (tile === 1) {
          drawables.push({ sortY: y + 0.1, kind: 'pine', x, y });
        } else if (tile === 14) {
          drawables.push({ sortY: y + 0.12, kind: 'lush', x, y });
        } else if (tile === 24) {
          drawables.push({ sortY: y + 0.14, kind: 'palm', x, y });
        } else if (tile === 33) {
          drawables.push({ sortY: y + 0.12, kind: 'goldtree', x, y });
        } else if (tile === 34) {
          drawables.push({ sortY: y + 0.12, kind: 'browntree', x, y });
        } else if (tile === 19) {
          drawables.push({ sortY: y + 0.18, kind: 'lamp', x, y });
        } else if (tile === 20) {
          drawables.push({ sortY: y + 0.18, kind: 'gymsign', x, y });
        }
      }
    }

    for (const n of (this.currentMap.npcs || [])) {
      drawables.push({ sortY: n.y + 0.25, kind: 'npc', npc: n });
    }
    drawables.push({ sortY: this.renderY + 0.3, kind: 'player' });
    drawables.sort((a, b) => a.sortY - b.sortY);

    for (const item of drawables) {
      if (item.kind === 'pine') {
        this.drawSprite(3, 1, 2, 2, item.x * T - camX - 8, item.y * T - camY - 14, T + 16, T + 16);
      } else if (item.kind === 'lush') {
        this.drawSprite(5, 1, 3, 3, item.x * T - camX - 12, item.y * T - camY - 22, T + 24, T + 24);
      } else if (item.kind === 'goldtree') {
        this.drawSprite(19, 1, 3, 3, item.x * T - camX - 12, item.y * T - camY - 22, T + 24, T + 24);
      } else if (item.kind === 'browntree') {
        this.drawSprite(22, 1, 2, 3, item.x * T - camX - 8, item.y * T - camY - 22, T + 16, T + 24);
      } else if (item.kind === 'palm') {
        this.drawSprite(14, 1, 2, 2, item.x * T - camX - 10, item.y * T - camY - 20, T + 20, T + 22);
      } else if (item.kind === 'lamp') {
        this.drawSprite(13, 0, 1, 2, item.x * T - camX, item.y * T - camY - T, T, T * 2);
      } else if (item.kind === 'gymsign') {
        this.drawSprite(12, 0, 1, 2, item.x * T - camX, item.y * T - camY - T + 4, T, T * 2 - 4);
      } else if (item.kind === 'building') {
        const dx = item.x * T - camX;
        const dy = item.y * T - camY;
        // 1:1 NATIVE TILE PROPORTIONS — EVERY DOOR SITS 100% INSIDE ITS EXACT DOOR TILE (dx, dy)!
        if (item.tile === 5)       this.drawSprite(0, 4, 4, 4, dx - 1 * T, dy - 3 * T, 4 * T, 4 * T); // Pokémon Center (door col 1)
        else if (item.tile === 9)  this.drawSprite(4, 4, 4, 4, dx - 1 * T, dy - 3 * T, 4 * T, 4 * T); // Poké Mart (door col 1)
        else if (item.tile === 6)  this.drawSprite(8, 4, 5, 4, dx - 2 * T, dy - 3 * T, 5 * T, 4 * T); // Grand Gym (door col 2)
        else if (item.tile === 8)  this.drawSprite(13, 4, 3, 4, dx - 1 * T, dy - 3 * T, 3 * T, 4 * T); // Red House (door col 1)
        else if (item.tile === 10) this.drawSprite(16, 4, 3, 4, dx - 1 * T, dy - 3 * T, 3 * T, 4 * T); // Blue House (door col 1)
        else if (item.tile === 30) this.drawSprite(19, 4, 4, 4, dx - 1 * T, dy - 3 * T, 4 * T, 4 * T); // Cozy Cabin (door col 1)
        else if (item.tile === 11) this.drawSprite(0, 8, 6, 4, dx - 2 * T, dy - 3 * T, 6 * T, 4 * T);  // Prof. Oak Lab (door col 2)
        else if (item.tile === 31) this.drawSprite(11, 8, 5, 5, dx - 1 * T, dy - 4 * T, 5 * T, 5 * T); // Large Timber Cabin (door col 1)
        else if (item.tile === 29) this.drawSprite(0, 13, 7, 6, dx - 3 * T, dy - 5 * T, 7 * T, 6 * T); // Pewter Science Museum (door col 3)
        else if (item.tile === 32) this.drawSprite(16, 1, 3, 3, dx - 1 * T, dy - 2 * T, 3 * T, 3 * T); // Mt. Moon Cave Entrance (arch col 1)
        else if (item.tile === 22) this.drawSprite(8, 1, 3, 3, dx - 1 * T, dy - 2 * T, 3 * T, 3 * T);  // Flower Planter
        else if (item.tile === 23) this.drawSprite(7, 8, 3, 4, dx, dy - 3 * T, 3 * T, 4 * T);          // Market Stall Tent
      } else if (item.kind === 'npc') {
        this.drawNpc(item.npc, item.npc.x * T - camX, item.npc.y * T - camY, T);
      } else if (item.kind === 'player') {
        this.drawPlayer(state, this.renderX * T - camX, this.renderY * T - camY, T);
      }
    }

    // Subtle atmospheric vignette in caves (Monte Moon!)
    if (isCave) {
      const cx = this.renderX * T - camX + T / 2;
      const cy = this.renderY * T - camY + T / 2;
      const grad = ctx.createRadialGradient(cx, cy, T * 2.5, cx, cy, this.canvas.width * 0.72);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(10, 12, 24, 0.42)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }
}
