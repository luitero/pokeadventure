export class DataLoader {
  constructor() {
    this.config = null;
    this.types = null;
    this.regions = [];
    this.pokemon = {};
    this.mapsCache = {};
  }

  async init() {
    const v = 'v10';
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
    for (const reg of this.regions) {
      const m = reg.maps.find(x => x.id === mapId);
      if (m) return { region: reg, mapMeta: m };
    }
    return { region: this.regions[0], mapMeta: this.regions[0].maps[0] };
  }

  async loadMap(mapId) {
    if (this.mapsCache[mapId]) return this.mapsCache[mapId];
    const { region, mapMeta } = this.getMapMeta(mapId);
    if (mapMeta.file) {
      try {
        const res = await fetch(`${mapMeta.file}?v10`);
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
    // Winding central plaza & paths
    for (let y = 2; y <= 13; y++) { tiles[y][9] = 3; tiles[y][10] = 3; }
    for (let x = 3; x <= 16; x++) { tiles[7][x] = 3; tiles[8][x] = 3; }
    for (let y = 6; y <= 9; y++) for (let x = 8; x <= 11; x++) tiles[y][x] = 13;

    // Place Pokémon Center (5,6), Gym (14,6), Poké Mart (5,11), House (14,11) with footprints (21)
    const placeB = (ax, ay, id, l, r, u) => {
      for (let yy = ay - u; yy <= ay; yy++) for (let xx = ax - l; xx <= ax + r; xx++) tiles[yy][xx] = 21;
      tiles[ay][ax] = id;
    };
    placeB(5, 6, 5, 1, 1, 1);
    placeB(14, 6, 6, 1, 2, 1);
    placeB(5, 11, 9, 1, 1, 1);
    placeB(14, 11, 10, 1, 1, 1);
    tiles[6][12] = 20; // Gym sign
    tiles[6][7] = 19;  // Lamppost
    tiles[11][7] = 19;

    // Rich tall grass patches & scenic pond
    for (let y = 1; y <= 3; y++) {
      for (let x = 2; x <= 7; x++) tiles[y][x] = 2;
      for (let x = 12; x <= 17; x++) tiles[y][x] = 2;
    }
    for (let y = 12; y <= 14; y++) {
      for (let x = 2; x <= 7; x++) tiles[y][x] = 4;
      for (let x = 12; x <= 17; x++) tiles[y][x] = 2;
    }
    // Flowers & fences
    tiles[4][8] = 15; tiles[4][11] = 15; tiles[10][8] = 15; tiles[10][11] = 15;
    tiles[9][2] = 12; tiles[9][3] = 12; tiles[9][16] = 12; tiles[9][17] = 12;

    return {
      id: mapMeta.id,
      name: mapMeta.name,
      width: w,
      height: h,
      spawn: { x: 9, y: 8 },
      warps: [],
      theme: region.theme,
      tiles
    };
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
