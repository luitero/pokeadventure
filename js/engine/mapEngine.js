export class MapEngine {
  constructor(canvas, dataLoader) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.data = dataLoader;
    this.tileSize = 24;
    this.currentMap = null;
    this.animTick = 0;

    // Smooth walking interpolation
    this.renderX = 7;
    this.renderY = 7;
    this.stepFrame = 0;

    // Cache for pre-rendered pixel-art tiles (16x16 upscaled cleanly to 24x24)
    this.tileCache = {};
    this.lastThemeKey = '';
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
    this.renderX = state.world.x;
    this.renderY = state.world.y;
    this.buildTileSprites(this.currentMap.theme);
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

  // Helper: create a 16x16 offscreen pixel-art sprite from an ASCII grid
  makePixelSprite(grid, palette, w = 16, h = 16) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    for (let y = 0; y < grid.length; y++) {
      const row = grid[y];
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch !== '.' && palette[ch]) {
          g.fillStyle = palette[ch];
          g.fillRect(x, y, 1, 1);
        }
      }
    }
    return c;
  }

  // Build GBA Ruby/Sapphire inspired 16x16 pixel-art tiles
  buildTileSprites(theme) {
    const t = theme || { grass: '#68b860', tallGrass: '#388848', path: '#e8d098', tree: '#206038' };
    const key = JSON.stringify(t);
    if (this.lastThemeKey === key) return;
    this.lastThemeKey = key;

    // 0: GBA Grass (vibrant Ruby/Sapphire palette with subtle tufts)
    this.tileCache.grass = this.makePixelSprite([
      'GGGGGGGGGGGGGGGG',
      'GGLGGGGGGGGGGGGG',
      'GGGGGGGGGGGGDGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGDGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGLGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGDGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGDGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGLGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGDG',
      'GGGGGGGGGGGGGGGG'
    ], { G: '#70c068', L: '#88d878', D: '#58a850' });

    // Flower variant for visual richness
    this.tileCache.flower = this.makePixelSprite([
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGRRGGGGGGGGG',
      'GGGGRYYRGGGGGGGG',
      'GGGGGRRGGGGGGGGG',
      'GGGGGDGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGWWGGGG',
      'GGGGGGGGGWYYWGGG',
      'GGGGGGGGGGWWGGGG',
      'GGGGGGGGGGDGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG'
    ], { G: '#70c068', D: '#408840', R: '#f05050', Y: '#f8e050', W: '#f8f8f8' });

    // 1: GBA Ruby/Sapphire Lush Rounded Tree with dark outline & canopy highlights
    this.tileCache.tree = this.makePixelSprite([
      '....OOOOOOOO....',
      '..OOLLLLLLLLOO..',
      '.OLLHHHHHHHHLLO.',
      '.OLHHLLLLLLHHLO.',
      'OLHLLMMMMMMLLHLO',
      'OLHMMMMMMMMMMHLO',
      'OMMMMMMMMMMMMMMO',
      'OMMMDDDDDDDDMMMO',
      'OMMDDDDDDDDDDMMO',
      '.ODDDDDDDDDDDDO.',
      '.OODDDDDDDDDDOO.',
      '..OODDDDDDDDOO..',
      '....OOTTTTOO....',
      '....OTBTTBTO....',
      '...OOTBTTBTOO...',
      '...SSSSSSSSSS...'
    ], {
      O: '#183828', // outline
      H: '#98e070', // bright highlight
      L: '#68c058', // light leaf
      M: '#409848', // mid leaf
      D: '#287038', // dark shadow leaf
      T: '#986838', // trunk
      B: '#704820', // trunk shadow
      S: 'rgba(0,0,0,0.28)'
    });

    // 2: GBA Tall Grass (2 frames for swaying animation)
    this.tileCache.tallGrass0 = this.makePixelSprite([
      'GGGGGGGGGGGGGGGG',
      'G.L..L..L..L..LG',
      'GDL.DL.DL.DL.DLG',
      'GDMLDMLDMLDMLDMG',
      'G.D..D..D..D..DG',
      'G.L..L..L..L..LG',
      'GDL.DL.DL.DL.DLG',
      'GDMLDMLDMLDMLDMG',
      'G.D..D..D..D..DG',
      'G.L..L..L..L..LG',
      'GDL.DL.DL.DL.DLG',
      'GDMLDMLDMLDMLDMG',
      'GDDDDDDDDDDDDDDG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG'
    ], { G: '#58a850', L: '#78d060', M: '#388840', D: '#205828' });

    this.tileCache.tallGrass1 = this.makePixelSprite([
      'GGGGGGGGGGGGGGGG',
      'G..L..L..L..L..G',
      'G.DL.DL.DL.DL.DG',
      'GDMLDMLDMLDMLDMG',
      'G.D..D..D..D..DG',
      'G..L..L..L..L..G',
      'G.DL.DL.DL.DL.DG',
      'GDMLDMLDMLDMLDMG',
      'G.D..D..D..D..DG',
      'G..L..L..L..L..G',
      'G.DL.DL.DL.DL.DG',
      'GDMLDMLDMLDMLDMG',
      'GDDDDDDDDDDDDDDG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG',
      'GGGGGGGGGGGGGGGG'
    ], { G: '#58a850', L: '#78d060', M: '#388840', D: '#205828' });

    // 3: GBA Warm Sandy Path
    this.tileCache.path = this.makePixelSprite([
      'PPPPPPPPPPPPPPPP',
      'PPPLPPPPPPPPPPPP',
      'PPPPPPPPPPDPPPPP',
      'PPPPPPPPPPPPPPPP',
      'PPPPDPPPPPPPPPPP',
      'PPPPPPPPPPPPPPPP',
      'PPPPPPPPPPPLPPPP',
      'PPPPPPPPPPPPPPPP',
      'PPDPPPPPPPPPPPPP',
      'PPPPPPPPPPPPPPPP',
      'PPPPPPPPPPDPPPPP',
      'PPPPPPPPPPPPPPPP',
      'PPPPPLPPPPPPPPPP',
      'PPPPPPPPPPPPPPPP',
      'PPPPPPPPPPPPDPPP',
      'PPPPPPPPPPPPPPPP'
    ], { P: '#e8d098', L: '#f8e8b8', D: '#d0b078' });

    // 4: GBA Shimmering Water (2 frames)
    this.tileCache.water0 = this.makePixelSprite([
      'WWWWWWWWWWWWWWWW',
      'WWLLLWWWWWWWWWWW',
      'WWWWWWWWWWWLLLWW',
      'WWWWWWWWWWWWWWWW',
      'WWWWWWDDWWWWWWWW',
      'WWWWWWWWWWWWWWWW',
      'WLLLWWWWWWWWWWWW',
      'WWWWWWWWWWLLLWWW',
      'WWWWWWWWWWWWWWWW',
      'WWWWWWWLLLWWWWWW',
      'WWWWWWWWWWWWWWWW',
      'WWDDWWWWWWWWWWWW',
      'WWWWWWWWWWWWLLLW',
      'WWWWWWWWWWWWWWWW',
      'WWWWLLLWWWWWWWWW',
      'WWWWWWWWWWWWWWWW'
    ], { W: '#4898f0', L: '#88d0f8', D: '#3078d0' });

    this.tileCache.water1 = this.makePixelSprite([
      'WWWWWWWWWWWWWWWW',
      'WWWWLLLWWWWWWWWW',
      'WWWWWWWWWWWWWLLW',
      'WWWWWWWWWWWWWWWW',
      'WWWWWWWWDDWWWWWW',
      'WWWWWWWWWWWWWWWW',
      'WWWLLLWWWWWWWWWW',
      'WWWWWWWWWWWWLLLW',
      'WWWWWWWWWWWWWWWW',
      'WWWWWWWWWLLLWWWW',
      'WWWWWWWWWWWWWWWW',
      'WWWWDDWWWWWWWWWW',
      'WLLLWWWWWWWWWWWW',
      'WWWWWWWWWWWWWWWW',
      'WWWWWWLLLWWWWWWW',
      'WWWWWWWWWWWWWWWW'
    ], { W: '#4898f0', L: '#88d0f8', D: '#3078d0' });

    // 5: GBA Pokémon Center (curved red roof, white Pokéball emblem, glass door)
    this.tileCache.pokecenter = this.makePixelSprite([
      '..OOOOOOOOOOOO..',
      '.ORRRRRRRRRRRRO.',
      'ORRRHHHHHHHHHRRO',
      'ORRRRRWWWRRRRRRO',
      'ORRRRWRRRWRRRRRO',
      'ODDDDWWWWWDDDDDO',
      'OOOOOOOOOOOOOOOO',
      'OWWWWWWWWWWWWWWO',
      'OWBBWDDDDDDWBBWO',
      'OWBBWDGGGGDWBBWO',
      'OWWWWDGGGGDWWWWO',
      'OWWWWDGGGGDWWWWO',
      'OWWWWDGGGGDWWWWO',
      'OGGGGGGGGGGGGGGO',
      'OOOOOOOOOOOOOOOO',
      '.SSSSSSSSSSSSSS.'
    ], {
      O: '#202030', R: '#e84848', H: '#ff7878', D: '#b02828',
      W: '#f8f8f8', B: '#68c0f8', G: '#a8d8f8', S: 'rgba(0,0,0,0.28)'
    });

    // 6: GBA Pokémon Gym (blue/gold roof, emblem, entrance)
    this.tileCache.gym = this.makePixelSprite([
      '..OOOOOOOOOOOO..',
      '.OBBBBBBBBBBBBO.',
      'OBBBHHHHHHHHHBBO',
      'OBBBBYYYYYBBBBBO',
      'OBBBBYBBBYBBBBBO',
      'ODDDDYYYYYDDDDDO',
      'OOOOOOOOOOOOOOOO',
      'OCCCCCCCCCCCCCCO',
      'OCWWCWWWWWWCWWCO',
      'OCWWCWPPPPWCWWCO',
      'OCCCCWPPPPWCCCCO',
      'OCCCCWPPPPWCCCCO',
      'OCCCCWPPPPWCCCCO',
      'OCCCCCCCCCCCCCCO',
      'OOOOOOOOOOOOOOOO',
      '.SSSSSSSSSSSSSS.'
    ], {
      O: '#202030', B: '#4868c8', H: '#7898f8', D: '#284090',
      Y: '#f8d038', C: '#d8dce8', W: '#f8f8f8', P: '#583888', S: 'rgba(0,0,0,0.28)'
    });

    // GBA-style Trainer (Brendan/Ruby inspired: white/red beanie, red jacket, black shorts)
    const pal = {
      O: '#181820', W: '#f8f8f8', R: '#e83838', D: '#a82020',
      H: '#383030', S: '#f8c898', E: '#181828', B: '#304058', G: '#48b848'
    };

    this.tileCache.trainer_down = this.makePixelSprite([
      '....OOOOOOOO....',
      '...OWWWWWWWWO...',
      '..OWWRRRRRRWWO..',
      '..OOGGGGGGGGOO..',
      '..OHSSSSSSSSHO..',
      '..OHSEESSEESHO..',
      '..OOHSSSSSSHOO..',
      '...OORRRRRROO...',
      '..ORRRRRRRRRRO..',
      '..ORWRRRRRRWRO..',
      '..OOSRRRRRRSOO..',
      '...OOBBBBBBOO...',
      '...OOBBOOBBOO...',
      '...OORROORROO...',
      '....OO....OO....',
      '................'
    ], pal);

    this.tileCache.trainer_up = this.makePixelSprite([
      '....OOOOOOOO....',
      '...OWWWWWWWWO...',
      '..OWWWWWWWWWWO..',
      '..OWWRRRRRRWWO..',
      '..OHHHHHHHHHHO..',
      '..OHHHHHHHHHHO..',
      '..OOHHHHHHHHOO..',
      '...OORRRRRROO...',
      '..ORRRRRRRRRRO..',
      '..ORRRRRRRRRRO..',
      '..OORRRRRRRROO..',
      '...OOBBBBBBOO...',
      '...OOBBOOBBOO...',
      '...OORROORROO...',
      '....OO....OO....',
      '................'
    ], pal);

    this.tileCache.trainer_left = this.makePixelSprite([
      '....OOOOOOOO....',
      '...OWWWWWWWWO...',
      '..OWWRRRRRRWWO..',
      '..OOGGGGGGGGOO..',
      '..OSSSSSSHHHHO..',
      '..OSEESSSHHHHO..',
      '..OSSSSSSHHHHO..',
      '...OORRRRRROO...',
      '...ORRRRRRRRO...',
      '...OSRRRRRRRO...',
      '...OORRRRRROO...',
      '....OBBBBBBO....',
      '....OOBBBBOO....',
      '....OORRRROO....',
      '.....OO..OO.....',
      '................'
    ], pal);

    this.tileCache.trainer_right = this.makePixelSprite([
      '....OOOOOOOO....',
      '...OWWWWWWWWO...',
      '..OWWRRRRRRWWO..',
      '..OOGGGGGGGGOO..',
      '..OHHHHSSSSSSO..',
      '..OHHHHSSSEESO..',
      '..OHHHHSSSSSSO..',
      '...OORRRRRROO...',
      '...ORRRRRRRRO...',
      '...ORRRRRRRSO...',
      '...OORRRRRROO...',
      '....OBBBBBBO....',
      '....OOBBBBOO....',
      '....OORRRROO....',
      '.....OO..OO.....',
      '................'
    ], pal);
  }

  render(state) {
    if (!this.currentMap) return;
    this.buildTileSprites(this.currentMap.theme);
    this.animTick++;

    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    const T = this.tileSize;
    const frame = (this.animTick >> 1) % 2;

    for (let y = 0; y < this.currentMap.height; y++) {
      for (let x = 0; x < this.currentMap.width; x++) {
        const tile = this.currentMap.tiles[y][x];
        const px = x * T;
        const py = y * T;

        // Always draw base grass underneath transparent sprites
        const isFlower = tile === 0 && ((x * 7 + y * 13) % 19 === 0);
        ctx.drawImage(isFlower ? this.tileCache.flower : this.tileCache.grass, px, py, T, T);

        if (tile === 1) {
          ctx.drawImage(this.tileCache.tree, px, py, T, T);
        } else if (tile === 2) {
          ctx.drawImage(frame === 0 ? this.tileCache.tallGrass0 : this.tileCache.tallGrass1, px, py, T, T);
        } else if (tile === 3 || tile === 7) {
          ctx.drawImage(this.tileCache.path, px, py, T, T);
          // Subtle GBA path edge border against grass
          ctx.fillStyle = '#b89458';
          if (this.getTile(x, y - 1) !== 3 && this.getTile(x, y - 1) !== 7) ctx.fillRect(px, py, T, 2);
          if (this.getTile(x, y + 1) !== 3 && this.getTile(x, y + 1) !== 7) ctx.fillRect(px, py + T - 2, T, 2);
          if (this.getTile(x - 1, y) !== 3 && this.getTile(x - 1, y) !== 7) ctx.fillRect(px, py, 2, T);
          if (this.getTile(x + 1, y) !== 3 && this.getTile(x + 1, y) !== 7) ctx.fillRect(px + T - 2, py, 2, T);

          if (tile === 7) {
            // Warp arrow indicator
            ctx.fillStyle = '#facc15';
            ctx.fillRect(px + 8, py + 8, 8, 8);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(px + 10, py + 10, 4, 4);
          }
        } else if (tile === 4) {
          ctx.drawImage(frame === 0 ? this.tileCache.water0 : this.tileCache.water1, px, py, T, T);
          // Shoreline border against non-water tiles
          ctx.fillStyle = '#e8d098';
          if (this.getTile(x, y - 1) !== 4) ctx.fillRect(px, py, T, 3);
          if (this.getTile(x, y + 1) !== 4) ctx.fillRect(px, py + T - 2, T, 2);
          if (this.getTile(x - 1, y) !== 4) ctx.fillRect(px, py, 2, T);
          if (this.getTile(x + 1, y) !== 4) ctx.fillRect(px + T - 2, py, 2, T);
        } else if (tile === 5) {
          ctx.drawImage(this.tileCache.pokecenter, px, py, T, T);
        } else if (tile === 6) {
          ctx.drawImage(this.tileCache.gym, px, py, T, T);
        }
      }
    }

    // Draw GBA Trainer with subtle shadow and step bobbing
    const tx = state.world.x * T;
    const ty = state.world.y * T - 4; // Slight 3/4 GBA perspective overlap
    const bob = (this.stepFrame % 2 === 1) ? -1 : 0;

    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.beginPath();
    ctx.ellipse(tx + T / 2, state.world.y * T + T - 4, 7, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const spriteKey = 'trainer_' + (state.world.dir || 'down');
    ctx.drawImage(this.tileCache[spriteKey] || this.tileCache.trainer_down, tx, ty + bob, T, T);
  }
}
