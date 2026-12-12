export class DataLoader {
  constructor() {
    this.config = null;
    this.types = null;
    this.regions = [];
    this.pokemon = {};
    this.mapsCache = {};
  }

  async init() {
    const v = 'v13';
    const [config, types, regions, pokemonBase] = await Promise.all([
      fetch(`./data/config.json?${v}`).then(r => r.json()),
      fetch(`./data/types.json?${v}`).then(r => r.json()),
      fetch(`./data/regions.json?${v}`).then(r => r.json()),
      fetch(`./data/pokemon_base.json?${v}`).then(r => r.json())
    ]);
    this.config = config;
    this.types = types;
    this.regions = regions;
    this.pokemon = pokemonBase;
  }

  getSpecies(id) {
    const key = String(id);
    if (this.pokemon[key]) return this.pokemon[key];
    return {
      id: Number(id),
      name: `Pokémon #${id}`,
      types: ['Normal'],
      stats: { hp: 70, atk: 70, def: 70, spa: 70, spd: 70, spe: 70 },
      catchRate: 75,
      baseXp: 120,
      evo: null,
      moves: [{ name: 'Placaje', type: 'Normal', power: 50 }]
    };
  }

  getRegion(regionId) {
    return this.regions.find(r => r.id === regionId) || this.regions[0];
  }

  getMapMeta(mapId) {
    if (mapId && mapId.startsWith('int_')) {
      const names = {
        int_pokecenter: 'Centro Pokémon',
        int_mart: 'Tienda Pokémon',
        int_lab: 'Laboratorio Oak',
        int_house: 'Casa de Bruno',
        int_gym: 'Estadio del Gimnasio',
        int_museum: 'Museo de la Ciencia',
        int_cerulean_gym: 'Gimnasio Acuático Celeste'
      };
      return {
        region: this.regions[0],
        mapMeta: { id: mapId, name: names[mapId] || 'Interior', minLevel: 1, maxLevel: 1, encounters: [] }
      };
    }
    for (const reg of this.regions) {
      const m = reg.maps.find(x => x.id === mapId);
      if (m) return { region: reg, mapMeta: m };
    }
    return { region: this.regions[0], mapMeta: this.regions[0].maps[0] };
  }

  async loadMap(mapId) {
    if (this.mapsCache[mapId]) return this.mapsCache[mapId];

    // Load interior maps directly from ./data/maps/int_*.json
    if (mapId && mapId.startsWith('int_')) {
      const res = await fetch(`./data/maps/${mapId}.json?v13`);
      if (res.ok) {
        const data = await res.json();
        this.mapsCache[mapId] = data;
        return data;
      }
    }

    const { region, mapMeta } = this.getMapMeta(mapId);
    if (mapMeta.file) {
      try {
        const res = await fetch(`${mapMeta.file}?v13`);
        if (res.ok) {
          const data = await res.json();
          this.mapsCache[mapId] = { ...data, theme: region.theme };
          return this.mapsCache[mapId];
        }
      } catch (e) {
        console.warn('Map load fallback for', mapId, e);
      }
    }
    const generated = this.generateProceduralRoute(mapMeta, region);
    this.mapsCache[mapId] = generated;
    return generated;
  }

  generateProceduralRoute(mapMeta, region) {
    const w = 24, h = 18;
    const tiles = Array.from({ length: h }, () => Array(w).fill(0));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (y === 0 || y === h - 1 || x === 0 || x === w - 1) {
          tiles[y][x] = (x + y) % 2 === 0 ? 14 : 33;
        }
      }
    }
    for (let y = 2; y <= 15; y++) { tiles[y][11] = 3; tiles[y][12] = 3; }
    for (let x = 3; x <= 20; x++) { tiles[7][x] = 3; tiles[8][x] = 3; tiles[13][x] = 3; tiles[14][x] = 3; }
    for (let y = 7; y <= 10; y++) for (let x = 10; x <= 13; x++) tiles[y][x] = 13;

    const placeB = (ax, ay, id, l, r, u) => {
      for (let yy = ay - u; yy <= ay; yy++) for (let xx = ax - l; xx <= ax + r; xx++) tiles[yy][xx] = 21;
      tiles[ay][ax] = id;
    };
    placeB(5, 6, 5, 1, 2, 2);     // Pokémon Center (4x4)
    placeB(17, 6, 6, 2, 2, 2);    // Grand Gym (5x4)
    placeB(5, 12, 9, 1, 2, 2);    // Poké Mart (4x4)
    placeB(17, 12, 30, 1, 2, 2);  // Cozy Cabin (4x4)
    tiles[6][14] = 20;            // Gym sign
    tiles[7][9] = 19; tiles[7][14] = 19;
    tiles[9][10] = 17;            // Route sign

    for (let y = 1; y <= 2; y++) {
      for (let x = 2; x <= 9; x++) tiles[y][x] = 2;
      for (let x = 14; x <= 21; x++) tiles[y][x] = 2;
    }
    for (let y = 15; y <= 16; y++) {
      for (let x = 2; x <= 8; x++) tiles[y][x] = 4;
      for (let x = 15; x <= 21; x++) tiles[y][x] = 2;
    }
    tiles[15][5] = 26; tiles[15][3] = 36; tiles[16][7] = 37;
    tiles[12][2] = 24; tiles[12][21] = 24;
    tiles[10][10] = 15; tiles[10][13] = 15;

    return {
      id: mapMeta.id,
      name: mapMeta.name,
      width: w,
      height: h,
      spawn: { x: 11, y: 9 },
      warps: [],
      signs: [
        { x: 10, y: 9, title: mapMeta.name.toUpperCase(), text: `Región de ${region.name} (Nv. ${mapMeta.minLevel}–${mapMeta.maxLevel}). ¡Entra al Gran Gimnasio para retar a ${region.boss.name}!` },
        { x: 14, y: 6, title: 'GIMNASIO POKÉMON', text: `Líder de ${region.name}: ${region.boss.name}. ¡Demuestra el poder de tu equipo!` }
      ],
      npcs: [
        { id: `${mapMeta.id}_npc`, name: 'Guía Local', sprite: 12, dir: 'down', x: 13, y: 9, dialogue: `¡Bienvenido a ${mapMeta.name}! Los Pokémon salvajes de esta zona rondan el Nv. ${mapMeta.minLevel}–${mapMeta.maxLevel}.` }
      ],
      theme: region.theme,
      tiles
    };
  }

  getItemIconUrl(itemId) {
    return `./assets/items/${itemId}.png?v13`;
  }

  getSpriteUrl(id, isShiny = false) {
    const tpl = isShiny ? this.config.spriteSources.remoteShiny : this.config.spriteSources.remoteNormal;
    return tpl.replace('{id}', String(id));
  }

  applySprite(imgEl, id, isShiny = false) {
    if (!imgEl || !id) return;
    const url = this.getSpriteUrl(id, isShiny);
    imgEl.classList.toggle('shiny', !!isShiny);
    if (imgEl.dataset.currentSrc !== url) {
      imgEl.dataset.currentSrc = url;
      imgEl.src = url;
    }
  }
}
