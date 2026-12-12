export class IdleAI {
  constructor(mapEngine, battleEngine, dataLoader) {
    this.map = mapEngine;
    this.battle = battleEngine;
    this.data = dataLoader;
  }

  shouldAutoCatch(state, enemy) {
    const s = state.settings;
    const ball = s.autoBall || 'pokeball';
    if ((state.bag[ball] || 0) <= 0) return false;
    if (s.catchShiny && enemy.isShiny) return true;
    if (s.catchAll) return true;
    const dex = state.pokedex[String(enemy.speciesId)];
    if (s.catchNew && (!dex || !dex.caught)) return true;
    return false;
  }

  step(state) {
    if (state.settings.mode !== 'auto' || !state.started) return null;

    // 0. If inside an interior room, signal main loop to step back outside to farm!
    if (this.map.currentMap?.isInterior) {
      return { exitInterior: true, log: '🚪 Saliendo al exterior para entrenar en modo AUTO...' };
    }

    // 1. If in battle, fight or auto-catch
    if (this.battle.activeBattle) {
      const enemy = this.battle.activeBattle.enemy;
      if (!this.battle.activeBattle.isBoss && this.shouldAutoCatch(state, enemy)) {
        const eStats = this.battle.save.computeStats(enemy);
        if (enemy.currentHp <= eStats.maxHp * 0.55 || state.settings.autoBall === 'masterball') {
          return this.battle.tryCatch(state, state.settings.autoBall);
        }
      }
      return this.battle.executePlayerMove(state, -1);
    }

    // 2. Auto-heal if lead HP is low (< 25%)
    const lead = this.battle.getLeadPokemon(state);
    if (!lead) {
      this.battle.healTeam(state);
      return { log: '❤️ Equipo curado automáticamente.' };
    }
    const leadStats = this.battle.save.computeStats(lead);
    if (lead.currentHp < leadStats.maxHp * 0.25) {
      this.battle.healTeam(state);
      return { log: '❤️ Descanso rápido en el Centro Pokémon (PS al 100%).' };
    }

    // 3. Smart BFS navigation to nearest tall grass
    const curTile = this.map.getTile(state.world.x, state.world.y);
    let dir = null;

    if (!this.map.isEncounterTile(curTile)) {
      dir = this.map.findNextStepToTallGrass(state);
    } else {
      const dirs = ['up', 'down', 'left', 'right'].sort(() => Math.random() - 0.5);
      for (const d of dirs) {
        const nx = state.world.x + (d === 'right' ? 1 : d === 'left' ? -1 : 0);
        const ny = state.world.y + (d === 'down' ? 1 : d === 'up' ? -1 : 0);
        if (this.map.isEncounterTile(this.map.getTile(nx, ny)) && !this.map.getNpcAt(nx, ny)) {
          dir = d;
          break;
        }
      }
    }

    if (!dir) dir = ['up', 'down', 'left', 'right'][Math.floor(Math.random() * 4)];

    const res = this.map.tryMove(state, dir);
    if (res.moved && res.inTallGrass && Math.random() < this.data.config.encounterRatePerGrassStep) {
      this.battle.startWildBattle(state);
      return { log: this.battle.activeBattle.log };
    }
    return null;
  }
}
