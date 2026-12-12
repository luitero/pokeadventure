export class MapEngine {
  constructor(canvas, dataLoader) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.data = dataLoader;

    // Exact 2x integer GBA scale: 32x32 px per tile on 416x320 canvas
    this.tileSize = 32;
    this.currentMap = null;
    this.lastState = null;

    this.renderX = 11;
    this.renderY = 8;
    this.stepFrame = 0;
    this.animStart = performance.now();

    const v = 'v13';
    // Modular per-biome tilesets: hoenn (16px native), caves (32px native), celeste (32px native)
    this.tilesets = {};
    for (const [key, src, srcUnit] of [
      ['hoenn',   `./assets/tilesets/hoenn_tileset.png?${v}`, 16],
      ['caves',   `./assets/tilesets/kanto_caves.png?${v}`,   32],
      ['celeste', `./assets/tilesets/kanto_celeste.png?${v}`, 32],
    ]) {
      const img = new Image();
      const entry = { img, loaded: false, unit: srcUnit };
      img.onload = () => { entry.loaded = true; if (this.lastState) this.render(this.lastState); };
      img.src = src;
      this.tilesets[key] = entry;
    }

    // 3 Playable Protagonists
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

    // 20 Official OW Pack NPCs x 4 directions (1280 x 256, 64x64 cells)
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
      img.src = `${src}?v13`;
      this.bgCache.set(src, entry);
    }
    return this.bgCache.get(src);
  }

  getTilesetKey() {
    return this.currentMap?.tileset || 'hoenn';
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
    const ts = this.getTilesetKey();
    if (ts === 'caves') {
      return tile === 0 || tile === 1 || tile === 2 || tile === 3 || tile === 7 ||
             tile === 8 || tile === 9 || tile === 10 || tile === 11 || tile === 12 || tile === 22;
    }
    if (ts === 'celeste') {
      return tile === 0 || tile === 1 || tile === 2 || tile === 3 || tile === 4 ||
             tile === 5 || tile === 6 || tile === 7 || tile === 11 || tile === 12 ||
             tile === 15 || tile === 16;
    }
    return tile === 0 || tile === 2 || tile === 3 || tile === 7 || tile === 13 ||
           tile === 15 || tile === 25 || tile === 26 || tile === 39 || tile === 40 || tile === 43;
  }

  isEncounterTile(tile) {
    if (this.currentMap?.isInterior) return false;
    const ts = this.getTilesetKey();
    if (ts === 'caves') return tile === 0 || tile === 2;
    if (ts === 'celeste') return tile === 2 || tile === 3;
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
      const ts = this.getTilesetKey();
      if (ts === 'hoenn') {
        if (tile === 17) return { type: 'sign', sign: { title: 'CARTEL', text: `Estás en ${this.currentMap.name}.` } };
        if (tile === 18) return { type: 'sign', sign: { title: 'BUZÓN', text: 'Un buzón limpio y bien cuidado.' } };
        if (tile === 20) return { type: 'sign', sign: { title: 'GIMNASIO POKÉMON', text: '¡Gimnasio oficial de la Liga Pokémon! Entra para desafiar al Líder.' } };
        if (tile === 10) return { type: 'sign', sign: { title: 'PUERTA CERRADA', text: 'No hay nadie en casa ahora mismo.' } };
        if (tile === 42) return { type: 'sign', sign: { title: 'CRISTAL LUNAR', text: 'Un cristal del Monte Moon que emite un destello azulado.' } };
      } else if (ts === 'caves') {
        if (tile === 20 || tile === 31 || tile === 32 || tile === 35 || tile === 44)
          return { type: 'sign', sign: { title: 'CRISTAL DE CUEVA', text: 'Un cristal mineral luminoso que ilumina las galerías subterráneas.' } };
        if (tile === 21) return { type: 'sign', sign: { title: 'FÓSIL ANTIGUO', text: 'Un fósil Pokémon perfectamente conservado en la roca.' } };
        if (tile === 28) return { type: 'sign', sign: { title: 'CÁPSULA DE OBJETO', text: 'Una cápsula Poké Ball dejada por un explorador.' } };
      } else if (ts === 'celeste') {
        if (tile === 17) return { type: 'sign', sign: { title: 'CARTEL', text: `Estás en ${this.currentMap.name}.` } };
        if (tile === 24) return { type: 'sign', sign: { title: 'GIMNASIO ACUÁTICO', text: 'Gimnasio de Ciudad Celeste — Líder Misty.' } };
        if (tile === 33) return { type: 'sign', sign: { title: 'FUENTE CELESTE', text: 'Agua cristalina y fresca en el corazón de Ciudad Celeste.' } };
      }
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

    if (!this.currentMap.isInterior) {
      // Custom per-map doorWarps (cave entrances, ladders, shafts)
      const dw = this.currentMap.doorWarps?.[String(tile)];
      if (dw) {
        return { moved: true, warp: dw };
      }

      const ts = this.getTilesetKey();
      if (ts === 'hoenn') {
        if (tile === 32) {
          return { moved: true, warp: { toMap: 'kanto_mtmoon', toX: 11, toY: 15 } };
        }
        const doorMap = {
          5: 'int_pokecenter', 6: 'int_gym', 8: 'int_house', 9: 'int_mart',
          11: 'int_lab', 29: 'int_museum', 30: 'int_house', 31: 'int_house'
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
      } else if (ts === 'celeste') {
        const doorMap = {
          38: 'int_pokecenter',
          39: 'int_cerulean_gym',
          40: 'int_mart',
          41: 'int_house',
          43: 'int_lab',
          45: 'int_house'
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

  drawFrom(tsKey, sx, sy, sw, sh, dx, dy, dw, dh) {
    const ts = this.tilesets[tsKey];
    if (!ts || !ts.loaded) return;
    const u = ts.unit;
    this.ctx.drawImage(
      ts.img,
      sx * u, sy * u, sw * u, sh * u,
      Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh)
    );
  }

  drawWarpChevron(x, y, dx, dy, T, pulse) {
    const ctx = this.ctx;
    ctx.fillStyle = `rgba(250, 204, 21, ${pulse.toFixed(2)})`;
    ctx.beginPath();
    const cx = dx + T / 2;
    const cy = dy + T / 2;
    if (y === 0) {
      ctx.moveTo(cx, cy - 8); ctx.lineTo(cx + 8, cy + 4); ctx.lineTo(cx - 8, cy + 4);
    } else if (x === 0) {
      ctx.moveTo(cx - 8, cy); ctx.lineTo(cx + 4, cy - 8); ctx.lineTo(cx + 4, cy + 8);
    } else if (x === this.currentMap.width - 1) {
      ctx.moveTo(cx + 8, cy); ctx.lineTo(cx - 4, cy - 8); ctx.lineTo(cx - 4, cy + 8);
    } else {
      ctx.moveTo(cx, cy + 8); ctx.lineTo(cx + 8, cy - 4); ctx.lineTo(cx - 8, cy - 4);
    }
    ctx.closePath();
    ctx.fill();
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
        const dirRow = { down: 0, up: 1, left: 2, right: 3 }[state.world.dir || 'down'] ?? 0;
        const frameCol = isMoving ? [1, 0, 2, 0][this.stepFrame % 4] : 0;
        ctx.drawImage(
          sheet.img,
          frameCol * 20, dirRow * 24, 20, 24,
          Math.round(px - 4), Math.round(py - 16), 40, 48
        );
      } else {
        const dirRow = { down: 0, left: 1, right: 2, up: 3 }[state.world.dir || 'down'] ?? 0;
        const frameCol = isMoving ? (this.stepFrame % 4) : 0;
        ctx.drawImage(
          sheet.img,
          frameCol * 64, dirRow * 64, 64, 64,
          Math.round(px - 7), Math.round(py - 15), 46, 46
        );
      }
    }

    // Classic GBA tall-grass leaf overlay!
    const tsKey = this.getTilesetKey();
    const curT = this.getTile(state.world.x, state.world.y);
    if (!this.currentMap.isInterior && tsKey !== 'caves' && curT === 2 && this.tilesets.hoenn.loaded) {
      ctx.drawImage(
        this.tilesets.hoenn.img,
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
    const animFrame = Math.floor(now / 480) % 2;
    const pulse = 0.6 + 0.4 * Math.sin(now / 260);

    // ===== 1. INTERIOR RENDERER =====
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
      if (bg && bg.loaded) ctx.drawImage(bg.img, -camX, -camY, mapW, mapH);

      for (const wp of (this.currentMap.warps || [])) {
        this.drawWarpChevron(wp.x, wp.y, wp.x * T - camX, wp.y * T - camY, T, pulse * 0.9);
      }

      const actors = [];
      for (const n of (this.currentMap.npcs || [])) actors.push({ sortY: n.y, kind: 'npc', npc: n });
      actors.push({ sortY: this.renderY + 0.05, kind: 'player' });
      actors.sort((a, b) => a.sortY - b.sortY);
      for (const a of actors) {
        if (a.kind === 'npc') this.drawNpc(a.npc, a.npc.x * T - camX, a.npc.y * T - camY, T);
        else this.drawPlayer(state, this.renderX * T - camX, this.renderY * T - camY, T);
      }
      return;
    }

    const tsKey = this.getTilesetKey();
    const mapW = this.currentMap.width * T;
    const mapH = this.currentMap.height * T;
    let camX = Math.max(0, Math.min(Math.max(0, mapW - this.canvas.width), Math.round(this.renderX * T + T / 2 - this.canvas.width / 2)));
    let camY = Math.max(0, Math.min(Math.max(0, mapH - this.canvas.height), Math.round(this.renderY * T + T / 2 - this.canvas.height / 2)));

    if (!this.tilesets[tsKey]?.loaded) {
      ctx.fillStyle = tsKey === 'caves' ? '#2c221e' : '#3d8a5c';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }

    // ===== 2. MODULAR CAVES RENDERER ("tileset": "caves") =====
    if (tsKey === 'caves') {
      ctx.fillStyle = this.currentMap.isVolcanic ? '#241414' : '#1b1d28';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      const drawables = [];
      const landmarkSet = new Set([30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44]);
      const baseFloorCol = this.currentMap.id === 'kanto_cerulean_cave' ? 2 : 0;

      for (let y = 0; y < this.currentMap.height; y++) {
        for (let x = 0; x < this.currentMap.width; x++) {
          const tile = this.currentMap.tiles[y][x];
          const dx = x * T - camX;
          const dy = y * T - camY;
          if (landmarkSet.has(tile)) drawables.push({ sortY: y + 0.15, kind: 'lm', tile, x, y });
          if (dx + T * 3 < 0 || dy + T * 3 < 0 || dx - T * 2 > this.canvas.width || dy - T * 2 > this.canvas.height) continue;

          // Base floor
          this.drawFrom('caves', baseFloorCol, 0, 1, 1, dx, dy, T, T);

          if (tile === 1)       this.drawFrom('caves', 1, 0, 1, 1, dx, dy, T, T);
          else if (tile === 2)  this.drawFrom('caves', 2, 0, 1, 1, dx, dy, T, T);
          else if (tile === 3)  this.drawFrom('caves', 3, 0, 1, 1, dx, dy, T, T);
          else if (tile === 4)  this.drawFrom('caves', animFrame === 0 ? 4 : 5, 0, 1, 1, dx, dy, T, T);
          else if (tile === 5)  this.drawFrom('caves', animFrame === 0 ? 6 : 7, 0, 1, 1, dx, dy, T, T);
          else if (tile === 6)  this.drawFrom('caves', animFrame === 0 ? 8 : 9, 0, 1, 1, dx, dy, T, T);
          else if (tile === 7) {
            this.drawFrom('caves', 1, 0, 1, 1, dx, dy, T, T);
            this.drawWarpChevron(x, y, dx, dy, T, pulse);
          }
          else if (tile === 8)  {
            // Bridge over water or lava
            const isLava = this.currentMap.isVolcanic;
            this.drawFrom('caves', isLava ? (animFrame === 0 ? 6 : 7) : (animFrame === 0 ? 4 : 5), 0, 1, 1, dx, dy, T, T);
            this.drawFrom('caves', 10, 0, 1, 1, dx, dy, T, T);
          }
          else if (tile === 9)  this.drawFrom('caves', 11, 0, 1, 1, dx, dy, T, T);
          else if (tile === 10) this.drawFrom('caves', 12, 0, 1, 1, dx, dy, T, T);
          else if (tile === 11) this.drawFrom('caves', 13, 0, 1, 1, dx, dy, T, T);
          else if (tile === 12) this.drawFrom('caves', 14, 0, 1, 1, dx, dy, T, T);
          else if (tile === 13) this.drawFrom('caves', 0, 1, 1, 1, dx, dy, T, T);
          else if (tile === 14) this.drawFrom('caves', 1, 1, 1, 1, dx, dy, T, T);
          else if (tile === 15) this.drawFrom('caves', 2, 1, 1, 1, dx, dy, T, T);
          else if (tile === 16) this.drawFrom('caves', 3, 1, 1, 1, dx, dy, T, T);
          else if (tile === 17) this.drawFrom('caves', 4, 1, 1, 1, dx, dy, T, T);
          else if (tile === 18) this.drawFrom('caves', 5, 1, 1, 1, dx, dy, T, T);
          else if (tile === 19) this.drawFrom('caves', 6, 1, 1, 1, dx, dy, T, T);
          else if (tile === 20) {
            ctx.fillStyle = `rgba(96, 210, 248, ${(0.16 + 0.12 * pulse).toFixed(2)})`;
            ctx.beginPath(); ctx.arc(dx + T / 2, dy + T / 2, T * 0.65, 0, Math.PI * 2); ctx.fill();
            this.drawFrom('caves', 7, 1, 1, 1, dx, dy, T, T);
          }
          else if (tile === 21) this.drawFrom('caves', 8, 1, 1, 1, dx, dy, T, T);
          else if (tile === 22) this.drawFrom('caves', 9, 1, 1, 1, dx, dy, T, T);
          else if (tile === 23) this.drawFrom('caves', 10, 1, 1, 1, dx, dy, T, T);
          else if (tile === 24) this.drawFrom('caves', 12, 1, 1, 1, dx, dy, T, T);
          else if (tile === 25) this.drawFrom('caves', 13, 1, 1, 1, dx, dy, T, T);
          else if (tile === 26) this.drawFrom('caves', 14, 1, 1, 1, dx, dy, T, T);
          else if (tile === 27) this.drawFrom('caves', 15, 1, 1, 1, dx, dy, T, T);
          else if (tile === 28) this.drawFrom('caves', 15, 0, 1, 1, dx, dy, T, T);
        }
      }

      for (const n of (this.currentMap.npcs || [])) drawables.push({ sortY: n.y + 0.25, kind: 'npc', npc: n });
      drawables.push({ sortY: this.renderY + 0.3, kind: 'player' });
      drawables.sort((a, b) => a.sortY - b.sortY);

      for (const it of drawables) {
        if (it.kind === 'npc') this.drawNpc(it.npc, it.npc.x * T - camX, it.npc.y * T - camY, T);
        else if (it.kind === 'player') this.drawPlayer(state, this.renderX * T - camX, this.renderY * T - camY, T);
        else if (it.kind === 'lm') {
          const dx = it.x * T - camX, dy = it.y * T - camY;
          const t = it.tile;
          if (t === 30)      this.drawFrom('caves', 0, 2, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 31) this.drawFrom('caves', 2, 2, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 32) this.drawFrom('caves', 4, 2, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 33) this.drawFrom('caves', 6, 2, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 34) this.drawFrom('caves', 8, 2, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 35) this.drawFrom('caves', 10, 2, 1, 2, dx, dy - T, T, 2 * T);
          else if (t === 36) this.drawFrom('caves', 11, 2, 1, 3, dx, dy - 2 * T, T, 3 * T);
          else if (t === 37) this.drawFrom('caves', 12, 2, 1, 3, dx, dy - 2 * T, T, 3 * T);
          else if (t === 38) this.drawFrom('caves', 13, 2, 3, 3, dx - T, dy - 2 * T, 3 * T, 3 * T);
          else if (t === 39) this.drawFrom('caves', 0, 5, 3, 3, dx - T, dy - 2 * T, 3 * T, 3 * T);
          else if (t === 40) this.drawFrom('caves', 3, 5, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 41) this.drawFrom('caves', 5, 5, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 42) this.drawFrom('caves', 7, 5, 3, 3, dx - T, dy - 2 * T, 3 * T, 3 * T);
          else if (t === 43) this.drawFrom('caves', 10, 5, 1, 2, dx, dy - T, T, 2 * T);
          else if (t === 44) this.drawFrom('caves', 11, 5, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
        }
      }

      // Atmospheric cave glow (warm volcanic amber vs cool crystal blue!)
      const cx = this.renderX * T - camX + T / 2;
      const cy = this.renderY * T - camY + T / 2;
      const grad = ctx.createRadialGradient(cx, cy, T * 2.5, cx, cy, this.canvas.width * 0.78);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, this.currentMap.isVolcanic ? 'rgba(32, 8, 6, 0.36)' : 'rgba(8, 16, 36, 0.38)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }

    // ===== 3. MODULAR CELESTE RENDERER ("tileset": "celeste") =====
    if (tsKey === 'celeste') {
      ctx.fillStyle = '#1f5438';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      const drawables = [];
      const bSet = new Set([25, 26, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46]);
      const isW = (t) => t === 8 || t === 9 || t === 10 || t === 11 || t === 12 || t === 13 || t === 14 || t === 34;

      for (let y = 0; y < this.currentMap.height; y++) {
        for (let x = 0; x < this.currentMap.width; x++) {
          const tile = this.currentMap.tiles[y][x];
          const dx = x * T - camX;
          const dy = y * T - camY;
          if (bSet.has(tile)) {
            // Festival Lantern Gate (36) draws OVER player when walking under it!
            drawables.push({ sortY: tile === 36 ? y + 0.55 : y + 0.15, kind: 'b', tile, x, y });
          }
          if (dx + T * 4 < 0 || dy + T * 4 < 0 || dx - T * 3 > this.canvas.width || dy - T * 3 > this.canvas.height) continue;

          // Base Hoenn grass
          this.drawFrom('celeste', (x + y) % 2 === 0 ? 0 : 1, 0, 1, 1, dx, dy, T, T);

          if (tile === 2)       this.drawFrom('celeste', 2, 0, 1, 1, dx, dy, T, T);
          else if (tile === 3)  this.drawFrom('celeste', 3, 0, 1, 1, dx, dy, T, T);
          else if (tile === 4)  this.drawFrom('celeste', 4, 0, 1, 1, dx, dy, T, T);
          else if (tile === 5)  this.drawFrom('celeste', 5, 0, 1, 1, dx, dy, T, T);
          else if (tile === 6)  this.drawFrom('celeste', 6, 0, 1, 1, dx, dy, T, T);
          else if (tile === 7) {
            this.drawFrom('celeste', 4, 0, 1, 1, dx, dy, T, T);
            this.drawWarpChevron(x, y, dx, dy, T, pulse);
          }
          else if (isW(tile)) {
            if (tile === 9) {
              this.drawFrom('celeste', animFrame === 0 ? 9 : 10, 0, 1, 1, dx, dy, T, T);
            } else if (tile === 10) {
              this.drawFrom('celeste', animFrame === 0 ? 7 : 8, 0, 1, 1, dx, dy, T, T);
              this.drawFrom('celeste', 11, 0, 1, 1, dx, dy, T, T);
            } else {
              this.drawFrom('celeste', animFrame === 0 ? 7 : 8, 0, 1, 1, dx, dy, T, T);
              if (tile === 8 || tile === 13 || tile === 14 || tile === 34) {
                ctx.fillStyle = '#e8d098';
                if (!isW(this.getTile(x, y - 1))) ctx.fillRect(dx, dy, T, 3);
                if (!isW(this.getTile(x, y + 1))) ctx.fillRect(dx, dy + T - 3, T, 3);
                if (!isW(this.getTile(x - 1, y))) ctx.fillRect(dx, dy, 3, T);
                if (!isW(this.getTile(x + 1, y))) ctx.fillRect(dx + T - 3, dy, 3, T);
              }
              if (tile === 11) this.drawFrom('celeste', 12, 0, 1, 1, dx, dy, T, T);
              else if (tile === 12) this.drawFrom('celeste', 13, 0, 1, 1, dx, dy, T, T);
              else if (tile === 13) this.drawFrom('celeste', 14, 0, 1, 1, dx, dy, T, T);
              else if (tile === 14) this.drawFrom('celeste', 15, 0, 1, 1, dx, dy, T, T);
            }
          }
          else if (tile === 15) this.drawFrom('celeste', 16, 0, 1, 1, dx, dy, T, T);
          else if (tile === 16) this.drawFrom('celeste', 17, 0, 1, 1, dx, dy, T, T);
          else if (tile === 17) this.drawFrom('celeste', 18, 0, 1, 1, dx, dy, T, T);
          else if (tile === 18) { this.drawFrom('celeste', 5, 0, 1, 1, dx, dy, T, T); this.drawFrom('celeste', 19, 0, 1, 1, dx, dy, T, T); }
          else if (tile === 19) { this.drawFrom('celeste', 5, 0, 1, 1, dx, dy, T, T); this.drawFrom('celeste', 20, 0, 1, 1, dx, dy, T, T); }
          else if (tile === 20) { this.drawFrom('celeste', 5, 0, 1, 1, dx, dy, T, T); this.drawFrom('celeste', 21, 0, 1, 1, dx, dy, T, T); }
          else if (tile === 21) this.drawFrom('celeste', 0, 1, 1, 1, dx, dy, T, T);
          else if (tile === 22) this.drawFrom('celeste', 1, 1, 1, 1, dx, dy, T, T);
          else if (tile === 23) drawables.push({ sortY: y + 0.18, kind: 'lamp', x, y });
          else if (tile === 24) drawables.push({ sortY: y + 0.18, kind: 'gymsign', x, y });
          else if (tile === 27 || tile === 28 || tile === 29 || tile === 30 || tile === 31) {
            drawables.push({ sortY: y + 0.12, kind: 'tree', tile, x, y });
          }
        }
      }

      for (const n of (this.currentMap.npcs || [])) drawables.push({ sortY: n.y + 0.25, kind: 'npc', npc: n });
      drawables.push({ sortY: this.renderY + 0.3, kind: 'player' });
      drawables.sort((a, b) => a.sortY - b.sortY);

      for (const it of drawables) {
        if (it.kind === 'npc') this.drawNpc(it.npc, it.npc.x * T - camX, it.npc.y * T - camY, T);
        else if (it.kind === 'player') this.drawPlayer(state, this.renderX * T - camX, this.renderY * T - camY, T);
        else if (it.kind === 'lamp') this.drawFrom('celeste', 2, 1, 1, 2, it.x * T - camX, it.y * T - camY - T, T, 2 * T);
        else if (it.kind === 'gymsign') this.drawFrom('celeste', 3, 1, 1, 2, it.x * T - camX, it.y * T - camY - T + 4, T, 2 * T - 4);
        else if (it.kind === 'tree') {
          const dx = it.x * T - camX, dy = it.y * T - camY;
          if (it.tile === 27)      this.drawFrom('celeste', 8, 1, 2, 3, dx - 12, dy - 38, T + 24, T + 40);
          else if (it.tile === 28) this.drawFrom('celeste', 10, 1, 2, 3, dx - 12, dy - 38, T + 24, T + 40);
          else if (it.tile === 29) this.drawFrom('celeste', 12, 1, 2, 3, dx - 12, dy - 38, T + 24, T + 40);
          else if (it.tile === 30) this.drawFrom('celeste', 14, 1, 2, 3, dx - 12, dy - 38, T + 24, T + 40);
          else if (it.tile === 31) this.drawFrom('celeste', 16, 1, 2, 2, dx - 10, dy - 20, T + 20, T + 22);
        } else if (it.kind === 'b') {
          const dx = it.x * T - camX, dy = it.y * T - camY;
          const t = it.tile;
          if (t === 25)      this.drawFrom('celeste', 4, 1, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 26) this.drawFrom('celeste', 6, 1, 2, 2, dx - T, dy - T, 2 * T, 2 * T);
          else if (t === 32) this.drawFrom('celeste', 18, 1, 3, 3, dx - T, dy - 2 * T, 3 * T, 3 * T);
          else if (t === 33) this.drawFrom('celeste', 0, 4, 4, 4, dx - T, dy - 3 * T, 4 * T, 4 * T);
          else if (t === 34) this.drawFrom('celeste', 4, 4, 5, 4, dx - 2 * T, dy - 3 * T, 5 * T, 4 * T);
          else if (t === 35) this.drawFrom('celeste', 9, 4, 5, 4, dx - 2 * T, dy - 3 * T, 5 * T, 4 * T);
          else if (t === 36) this.drawFrom('celeste', 14, 4, 4, 4, dx, dy - 3 * T, 4 * T, 4 * T);
          else if (t === 37) this.drawFrom('celeste', 18, 4, 3, 3, dx - T, dy - 2 * T, 3 * T, 3 * T);
          else if (t === 38) this.drawFrom('celeste', 0, 8, 5, 5, dx - 2 * T, dy - 4 * T, 5 * T, 5 * T);
          else if (t === 39) this.drawFrom('celeste', 5, 8, 4, 5, dx - 1 * T, dy - 4 * T, 4 * T, 5 * T);
          else if (t === 40) this.drawFrom('celeste', 9, 8, 4, 5, dx - 2 * T, dy - 4 * T, 4 * T, 5 * T);
          else if (t === 41) this.drawFrom('celeste', 13, 8, 5, 5, dx - 1 * T, dy - 4 * T, 5 * T, 5 * T);
          else if (t === 42) this.drawFrom('celeste', 18, 8, 4, 5, dx - 1 * T, dy - 4 * T, 4 * T, 5 * T);
          else if (t === 43) this.drawFrom('celeste', 0, 13, 6, 5, dx - 4 * T, dy - 4 * T, 6 * T, 5 * T);
          else if (t === 44) this.drawFrom('celeste', 6, 13, 5, 5, dx - 2 * T, dy - 4 * T, 5 * T, 5 * T);
          else if (t === 45) this.drawFrom('celeste', 11, 13, 5, 4, dx - 2 * T, dy - 3 * T, 5 * T, 4 * T);
          else if (t === 46) this.drawFrom('celeste', 16, 13, 4, 3, dx - 1 * T, dy - 2 * T, 4 * T, 3 * T);
        }
      }
      return;
    }

    // ===== 4. ORIGINAL HOENN/KANTO-SOUTH RENDERER ("tileset": "hoenn") =====
    const isCave = !!this.currentMap.isCave;
    ctx.fillStyle = isCave ? '#2c221e' : '#1d4d34';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const drawables = [];
    const isPathLike = (t) => t === 3 || t === 7;
    const isWaterLike = (t) => t === 4 || t === 25 || t === 26 || t === 35 || t === 36 || t === 37;
    const buildingTiles = new Set([5, 6, 8, 9, 10, 11, 22, 23, 29, 30, 31, 32]);

    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        const tile = this.currentMap.tiles[y][x];
        const dx = x * T - camX;
        const dy = y * T - camY;
        if (buildingTiles.has(tile)) drawables.push({ sortY: y + 0.15, kind: 'building', tile, x, y });
        if (dx + T * 3 < 0 || dy + T * 3 < 0 || dx - T * 2 > this.canvas.width || dy - T * 2 > this.canvas.height) continue;

        if (isCave) this.drawFrom('hoenn', 21, 0, 1, 1, dx, dy, T, T);
        else this.drawFrom('hoenn', ((x + y) % 2 === 0) ? 0 : 1, 0, 1, 1, dx, dy, T, T);

        if (tile === 13) this.drawFrom('hoenn', 11, 0, 1, 1, dx, dy, T, T);
        else if (tile === 15) this.drawFrom('hoenn', animFrame === 0 ? 2 : 3, 0, 1, 1, dx, dy, T, T);
        else if (tile === 2) this.drawFrom('hoenn', 4, 0, 1, 1, dx, dy, T, T);
        else if (tile === 3 || tile === 7) {
          if (isCave && tile === 7) this.drawFrom('hoenn', 9, 13, 1, 1, dx, dy, T, T);
          else {
            const up = isPathLike(this.getTile(x, y - 1));
            const dn = isPathLike(this.getTile(x, y + 1));
            const lt = isPathLike(this.getTile(x - 1, y));
            const rt = isPathLike(this.getTile(x + 1, y));
            this.drawFrom('hoenn', !lt ? 0 : (!rt ? 2 : 1), !up ? 1 : (!dn ? 3 : 2), 1, 1, dx, dy, T, T);
          }
          if (tile === 7) this.drawWarpChevron(x, y, dx, dy, T, pulse);
        } else if (isWaterLike(tile)) {
          this.drawFrom('hoenn', animFrame === 0 ? 5 : 6, 0, 1, 1, dx, dy, T, T);
          if (tile === 4 || tile === 35 || tile === 36 || tile === 37) {
            ctx.fillStyle = isCave ? '#524036' : '#e8d098';
            if (!isWaterLike(this.getTile(x, y - 1))) ctx.fillRect(dx, dy, T, 3);
            if (!isWaterLike(this.getTile(x, y + 1))) ctx.fillRect(dx, dy + T - 3, T, 3);
            if (!isWaterLike(this.getTile(x - 1, y))) ctx.fillRect(dx, dy, 3, T);
            if (!isWaterLike(this.getTile(x + 1, y))) ctx.fillRect(dx + T - 3, dy, 3, T);
            if (tile === 35) this.drawFrom('hoenn', 18, 0, 1, 1, dx, dy, T, T);
            else if (tile === 36) this.drawFrom('hoenn', 19, 0, 1, 1, dx, dy, T, T);
            else if (tile === 37) this.drawFrom('hoenn', 20, 0, 1, 1, dx, dy, T, T);
          } else if (tile === 25) this.drawFrom('hoenn', 14, 0, 1, 1, dx, dy, T, T);
          else if (tile === 26) this.drawFrom('hoenn', 15, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 12) this.drawFrom('hoenn', 10, 0, 1, 1, dx, dy, T, T);
        else if (tile === 16) this.drawFrom('hoenn', 7, 0, 1, 1, dx, dy, T, T);
        else if (tile === 17) this.drawFrom('hoenn', 8, 0, 1, 1, dx, dy, T, T);
        else if (tile === 18) this.drawFrom('hoenn', 9, 0, 1, 1, dx, dy, T, T);
        else if (tile === 27) this.drawFrom('hoenn', 16, 0, 1, 1, dx, dy, T, T);
        else if (tile === 28) this.drawFrom('hoenn', 17, 0, 1, 1, dx, dy, T, T);
        else if (tile === 38) this.drawFrom('hoenn', 23, 4, 1, 1, dx, dy, T, T);
        else if (tile === 39) this.drawFrom('hoenn', 23, 5, 1, 1, dx, dy, T, T);
        else if (tile === 41) this.drawFrom('hoenn', 22, 0, 1, 1, dx, dy, T, T);
        else if (tile === 42) {
          ctx.fillStyle = `rgba(96, 210, 248, ${(0.18 + 0.14 * pulse).toFixed(2)})`;
          ctx.beginPath(); ctx.arc(dx + T / 2, dy + T / 2, T * 0.65, 0, Math.PI * 2); ctx.fill();
          this.drawFrom('hoenn', 23, 0, 1, 1, dx, dy, T, T);
        } else if (tile === 43) this.drawFrom('hoenn', 9, 13, 1, 1, dx, dy, T, T);
        else if (tile === 44) this.drawFrom('hoenn', 8, 13, 1, 1, dx, dy, T, T);
        else if (tile === 1) drawables.push({ sortY: y + 0.1, kind: 'pine', x, y });
        else if (tile === 14) drawables.push({ sortY: y + 0.12, kind: 'lush', x, y });
        else if (tile === 24) drawables.push({ sortY: y + 0.14, kind: 'palm', x, y });
        else if (tile === 33) drawables.push({ sortY: y + 0.12, kind: 'goldtree', x, y });
        else if (tile === 34) drawables.push({ sortY: y + 0.12, kind: 'browntree', x, y });
        else if (tile === 19) drawables.push({ sortY: y + 0.18, kind: 'lamp', x, y });
        else if (tile === 20) drawables.push({ sortY: y + 0.18, kind: 'gymsign', x, y });
      }
    }

    for (const n of (this.currentMap.npcs || [])) drawables.push({ sortY: n.y + 0.25, kind: 'npc', npc: n });
    drawables.push({ sortY: this.renderY + 0.3, kind: 'player' });
    drawables.sort((a, b) => a.sortY - b.sortY);

    for (const item of drawables) {
      if (item.kind === 'pine') this.drawFrom('hoenn', 3, 1, 2, 2, item.x * T - camX - 8, item.y * T - camY - 14, T + 16, T + 16);
      else if (item.kind === 'lush') this.drawFrom('hoenn', 5, 1, 3, 3, item.x * T - camX - 12, item.y * T - camY - 22, T + 24, T + 24);
      else if (item.kind === 'goldtree') this.drawFrom('hoenn', 19, 1, 3, 3, item.x * T - camX - 12, item.y * T - camY - 22, T + 24, T + 24);
      else if (item.kind === 'browntree') this.drawFrom('hoenn', 22, 1, 2, 3, item.x * T - camX - 8, item.y * T - camY - 22, T + 16, T + 24);
      else if (item.kind === 'palm') this.drawFrom('hoenn', 14, 1, 2, 2, item.x * T - camX - 10, item.y * T - camY - 20, T + 20, T + 22);
      else if (item.kind === 'lamp') this.drawFrom('hoenn', 13, 0, 1, 2, item.x * T - camX, item.y * T - camY - T, T, T * 2);
      else if (item.kind === 'gymsign') this.drawFrom('hoenn', 12, 0, 1, 2, item.x * T - camX, item.y * T - camY - T + 4, T, T * 2 - 4);
      else if (item.kind === 'building') {
        const dx = item.x * T - camX, dy = item.y * T - camY;
        if (item.tile === 5)       this.drawFrom('hoenn', 0, 4, 4, 4, dx - 1 * T, dy - 3 * T, 4 * T, 4 * T);
        else if (item.tile === 9)  this.drawFrom('hoenn', 4, 4, 4, 4, dx - 1 * T, dy - 3 * T, 4 * T, 4 * T);
        else if (item.tile === 6)  this.drawFrom('hoenn', 8, 4, 5, 4, dx - 2 * T, dy - 3 * T, 5 * T, 4 * T);
        else if (item.tile === 8)  this.drawFrom('hoenn', 13, 4, 3, 4, dx - 1 * T, dy - 3 * T, 3 * T, 4 * T);
        else if (item.tile === 10) this.drawFrom('hoenn', 16, 4, 3, 4, dx - 1 * T, dy - 3 * T, 3 * T, 4 * T);
        else if (item.tile === 30) this.drawFrom('hoenn', 19, 4, 4, 4, dx - 1 * T, dy - 3 * T, 4 * T, 4 * T);
        else if (item.tile === 11) this.drawFrom('hoenn', 0, 8, 6, 4, dx - 2 * T, dy - 3 * T, 6 * T, 4 * T);
        else if (item.tile === 31) this.drawFrom('hoenn', 11, 8, 5, 5, dx - 1 * T, dy - 4 * T, 5 * T, 5 * T);
        else if (item.tile === 29) this.drawFrom('hoenn', 0, 13, 7, 6, dx - 3 * T, dy - 5 * T, 7 * T, 6 * T);
        else if (item.tile === 32) this.drawFrom('hoenn', 16, 1, 3, 3, dx - 1 * T, dy - 2 * T, 3 * T, 3 * T);
        else if (item.tile === 22) this.drawFrom('hoenn', 8, 1, 3, 3, dx - 1 * T, dy - 2 * T, 3 * T, 3 * T);
        else if (item.tile === 23) this.drawFrom('hoenn', 7, 8, 3, 4, dx, dy - 3 * T, 3 * T, 4 * T);
      } else if (item.kind === 'npc') this.drawNpc(item.npc, item.npc.x * T - camX, item.npc.y * T - camY, T);
      else if (item.kind === 'player') this.drawPlayer(state, this.renderX * T - camX, this.renderY * T - camY, T);
    }
  }
}
