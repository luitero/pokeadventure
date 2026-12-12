export class DataLoader {
  constructor() {
    this.config = null;
    this.types = null;
    this.regions = [];
    this.pokemon = {};
    this.mapsCache = {};
  }

  async init() {
    const v = 'v11';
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
        int_gym: 'Estadio del Gimnasio'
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
      const res = await fetch(`./data/maps/${mapId}.json?v11`);
      if (res.ok) {
        const data = await res.json();
        this.mapsCache[mapId] = data;
        return data;
      }
    }

    const { region, mapMeta } = this.getMapMeta(mapId);
    if (mapMeta.file) {
      try {
        const res = await fetch(`${mapMeta.file}?v11`);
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
    const w = 20, h = 16;
    const tiles = Array.from({ length: h }, () => Array(w).fill(0));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (y === 0 || y === h - 1 || x === 0 || x === w - 1) {
          tiles[y][x] = (x + y) % 2 === 0 ? 14 : 1;
        }
      }
    }
    for (let y = 2; y <= 13; y++) { tiles[y][9] = 3; tiles[y][10] = 3; }
    for (let x = 3; x <= 16; x++) { tiles[7][x] = 3; tiles[8][x] = 3; }
    for (let y = 6; y <= 9; y++) for (let x = 8; x <= 11; x++) tiles[y][x] = 13;

    const placeB = (ax, ay, id, l, r, u) => {
      for (let yy = ay - u; yy <= ay; yy++) for (let xx = ax - l; xx <= ax + r; xx++) tiles[yy][xx] = 21;
      tiles[ay][ax] = id;
    };
    placeB(5, 6, 5, 1, 1, 1);    // Poké Center
    placeB(14, 6, 6, 2, 2, 2);   // GRAND Gym
    placeB(5, 11, 9, 1, 1, 1);   // Poké Mart
    placeB(14, 11, 22, 1, 1, 1); // Blooming Flower Planter
    tiles[6][11] = 20;           // Gym sign
    tiles[6][7] = 19;            // Lamppost
    tiles[11][7] = 19;
    tiles[8][8] = 17;            // Route sign

    for (let y = 1; y <= 3; y++) {
      for (let x = 2; x <= 7; x++) tiles[y][x] = 2;
      for (let x = 12; x <= 17; x++) tiles[y][x] = 2;
    }
    for (let y = 12; y <= 14; y++) {
      for (let x = 2; x <= 7; x++) tiles[y][x] = 4;
      for (let x = 12; x <= 17; x++) tiles[y][x] = 2;
    }
    tiles[12][5] = 26; // Wooden pier
    tiles[4][8] = 15; tiles[4][11] = 15; tiles[10][8] = 15; tiles[10][11] = 15;
    tiles[9][2] = 24; tiles[9][17] = 24; // Palm trees

    return {
      id: mapMeta.id,
      name: mapMeta.name,
      width: w,
      height: h,
      spawn: { x: 9, y: 8 },
      warps: [],
      signs: [
        { x: 8, y: 8, title: mapMeta.name.toUpperCase(), text: `Región de ${region.name} (Nv. ${mapMeta.minLevel}–${mapMeta.maxLevel}). ¡Entra al Gran Gimnasio para retar a ${region.boss.name}!` },
        { x: 11, y: 6, title: 'GIMNASIO POKÉMON', text: `Líder de ${region.name}: ${region.boss.name}. ¡Demuestra el poder de tu equipo!` }
      ],
      npcs: [
        { id: `${mapMeta.id}_npc`, name: 'Guía Local', sprite: 4, x: 10, y: 9, dialogue: `¡Bienvenido a ${mapMeta.name}! Los Pokémon salvajes de esta zona rondan el Nv. ${mapMeta.minLevel}–${mapMeta.maxLevel}.` }
      ],
      theme: region.theme,
      tiles
    };
  }

  getItemIconUrl(itemId) {
    return `./assets/items/${itemId}.png?v11`;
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
