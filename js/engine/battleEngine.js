export class BattleEngine {
  constructor(dataLoader, saveManager) {
    this.data = dataLoader;
    this.save = saveManager;
    this.activeBattle = null; // { isBoss, bossName, bossQueue, enemy, log }
  }

  getEffectiveness(moveType, targetTypes) {
    const chart = this.data.types.chart[moveType] || {};
    let mult = 1.0;
    for (const t of targetTypes) {
      if (chart[t] !== undefined) mult *= chart[t];
    }
    return mult;
  }

  getLeadPokemon(state) {
    return state.team.find(m => m.currentHp > 0) || null;
  }

  registerPokedex(state, speciesId, { seen = false, caught = false, shiny = false, defeated = false }) {
    const key = String(speciesId);
    if (!state.pokedex[key]) {
      state.pokedex[key] = { seen: false, caught: false, shiny: false, defeated: 0 };
    }
    if (seen) state.pokedex[key].seen = true;
    if (caught) state.pokedex[key].caught = true;
    if (shiny) state.pokedex[key].shiny = true;
    if (defeated) state.pokedex[key].defeated = (state.pokedex[key].defeated || 0) + 1;
  }

  startWildBattle(state) {
    const { mapMeta } = this.data.getMapMeta(state.world.mapId);
    const pool = mapMeta.encounters && mapMeta.encounters.length ? mapMeta.encounters : [16, 19];
    const speciesId = pool[Math.floor(Math.random() * pool.length)];
    const lvl = Math.floor(Math.random() * (mapMeta.maxLevel - mapMeta.minLevel + 1)) + mapMeta.minLevel;

    const shinyRate = this.data.config.shinyChance * (state.bag.shinycharm > 0 ? this.data.config.shinyCharmMultiplier : 1);
    const isShiny = Math.random() < shinyRate;
    const enemy = this.save.createPokemon(speciesId, lvl, isShiny);
    const sp = this.data.getSpecies(speciesId);

    this.registerPokedex(state, speciesId, { seen: true });

    this.activeBattle = {
      isBoss: false,
      bossName: null,
      bossQueue: [],
      enemy,
      log: isShiny
        ? `✨ ¡Un ${sp.name} SHINY salvaje (Nv.${lvl}) ha aparecido!`
        : `¡Un ${sp.name} salvaje (Nv.${lvl}) ha aparecido!`
    };
    return this.activeBattle;
  }

  startBossBattle(state) {
    const region = this.data.getRegion(state.world.regionId);
    if (!region || !region.boss) return null;
    const queue = region.boss.team.map(t => this.save.createPokemon(t.id, t.level, false));
    const first = queue.shift();
    const sp = this.data.getSpecies(first.speciesId);
    this.registerPokedex(state, first.speciesId, { seen: true });

    this.activeBattle = {
      isBoss: true,
      regionId: region.id,
      bossName: region.boss.name,
      rewardMoney: region.boss.rewardMoney,
      bossQueue: queue,
      enemy: first,
      log: `🏆 ¡Desafías a ${region.boss.name}! Saca a ${sp.name} (Nv.${first.level}).`
    };
    return this.activeBattle;
  }


  startTrainerBattle(state, trainer) {
    if (!trainer || !trainer.team || !trainer.team.length) return null;
    const queue = trainer.team.map(t => this.save.createPokemon(t.id, t.level, false));
    const first = queue.shift();
    const sp = this.data.getSpecies(first.speciesId);
    this.registerPokedex(state, first.speciesId, { seen: true });

    this.activeBattle = {
      isBoss: false,
      isTrainer: true,
      trainerName: trainer.name,
      bossName: trainer.name,
      rewardMoney: trainer.rewardMoney || 500,
      bossQueue: queue,
      enemy: first,
      log: `⚔️ ¡${trainer.name} te desafía! Saca a ${sp.name} (Nv.${first.level}).`
    };
    return this.activeBattle;
  }

  calcDamage(attacker, defender, move) {
    const atkSp = this.data.getSpecies(attacker.speciesId);
    const defSp = this.data.getSpecies(defender.speciesId);
    const atkStats = this.save.computeStats(attacker);
    const defStats = this.save.computeStats(defender);

    const eff = this.getEffectiveness(move.type, defSp.types);
    if (eff === 0) return { damage: 0, eff };

    const stab = atkSp.types.includes(move.type) ? 1.5 : 1.0;
    const offensive = Math.max(atkStats.atk, atkStats.spa);
    const defensive = Math.max(defStats.def, defStats.spd);
    const random = 0.88 + Math.random() * 0.12;

    const baseDmg = (((2 * attacker.level) / 5 + 2) * move.power * (offensive / Math.max(1, defensive))) / 50 + 2;
    const dmg = Math.max(1, Math.floor(baseDmg * stab * eff * random));
    return { damage: dmg, eff };
  }

  chooseBestMove(attacker, defender) {
    const sp = this.data.getSpecies(attacker.speciesId);
    const defSp = this.data.getSpecies(defender.speciesId);
    let best = sp.moves[0];
    let bestScore = -1;
    for (const m of sp.moves) {
      const eff = this.getEffectiveness(m.type, defSp.types);
      const stab = sp.types.includes(m.type) ? 1.5 : 1.0;
      const score = m.power * eff * stab;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  executePlayerMove(state, moveIndex = -1) {
    if (!this.activeBattle) return null;
    const player = this.getLeadPokemon(state);
    if (!player) {
      this.healTeam(state);
      this.activeBattle = null;
      return { ended: true, log: 'Tu equipo se debilitó. Curado en el Centro Pokémon.' };
    }

    const enemy = this.activeBattle.enemy;
    const pSp = this.data.getSpecies(player.speciesId);
    const eSp = this.data.getSpecies(enemy.speciesId);

    const move = moveIndex >= 0 && pSp.moves[moveIndex]
      ? pSp.moves[moveIndex]
      : this.chooseBestMove(player, enemy);

    const { damage, eff } = this.calcDamage(player, enemy, move);
    enemy.currentHp = Math.max(0, enemy.currentHp - damage);

    let msg = `${pSp.name} usó ${move.name} (-${damage} PS).`;
    if (eff > 1) msg += ' ¡Súper eficaz!';
    else if (eff === 0) msg += ' No afecta...';
    else if (eff < 1) msg += ' Poco eficaz.';

    // Check enemy defeat
    if (enemy.currentHp <= 0) {
      return this.handleEnemyDefeated(state, player, enemy, msg);
    }

    // Enemy counterattack
    const eMove = this.chooseBestMove(enemy, player);
    const eRes = this.calcDamage(enemy, player, eMove);
    player.currentHp = Math.max(0, player.currentHp - eRes.damage);
    msg += ` ${eSp.name} usó ${eMove.name} (-${eRes.damage} PS).`;

    if (player.currentHp <= 0) {
      const nextLead = this.getLeadPokemon(state);
      if (!nextLead) {
        this.healTeam(state);
        this.activeBattle = null;
        return { ended: true, log: '¡Todo tu equipo cayó! Vuelves al Centro Pokémon y te curas.' };
      } else {
        const nextSp = this.data.getSpecies(nextLead.speciesId);
        msg += ` ¡Adelante, ${nextSp.name}!`;
      }
    }

    this.activeBattle.log = msg;
    return { ended: false, log: msg };
  }

  handleEnemyDefeated(state, player, enemy, prefixMsg) {
    const eSp = this.data.getSpecies(enemy.speciesId);
    this.registerPokedex(state, enemy.speciesId, { defeated: true });

    // XP and Money
    const xpGain = Math.max(8, Math.floor((eSp.baseXp * enemy.level * this.data.config.xpCurve.battleXpScale) / 4));
    const moneyGain = Math.floor(enemy.level * 22 + 30);
    state.money += moneyGain;

    const lvlMsgs = this.awardXp(state, player, xpGain);
    let msg = `${prefixMsg} ¡${eSp.name} derrotado! +${xpGain} XP, +${moneyGain}₽.`;
    if (lvlMsgs.length) msg += ' ' + lvlMsgs.join(' ');

    // If Boss or Trainer has more Pokémon in queue
    if ((this.activeBattle.isBoss || this.activeBattle.isTrainer) && this.activeBattle.bossQueue.length > 0) {
      const nextEnemy = this.activeBattle.bossQueue.shift();
      this.activeBattle.enemy = nextEnemy;
      const nSp = this.data.getSpecies(nextEnemy.speciesId);
      this.registerPokedex(state, nextEnemy.speciesId, { seen: true });
      msg += ` ${this.activeBattle.bossName} saca a ${nSp.name} (Nv.${nextEnemy.level})!`;
      this.activeBattle.log = msg;
      return { ended: false, log: msg };
    }

    // If Route Trainer defeated
    if (this.activeBattle.isTrainer) {
      const reward = this.activeBattle.rewardMoney || 500;
      state.money += reward;
      msg = `⚔️ ¡Venciste a ${this.activeBattle.trainerName}! Premio de entrenador: +${reward}₽.`;
    }

    // If Boss fully defeated
    if (this.activeBattle.isBoss) {
      const regId = this.activeBattle.regionId;
      if (!state.badges.includes(regId)) {
        state.badges.push(regId);
        msg = `🏆 ¡Has derrotado a ${this.activeBattle.bossName}! Medalla conseguida (+${this.activeBattle.rewardMoney}₽) y nueva región desbloqueada.`;
      } else {
        msg = `🏆 ¡Victoria contra ${this.activeBattle.bossName}! +${this.activeBattle.rewardMoney}₽.`;
      }
      state.money += this.activeBattle.rewardMoney;
    }

    this.activeBattle = null;
    return { ended: true, log: msg };
  }

  awardXp(state, mon, xpGain) {
    const msgs = [];
    const maxLvl = this.data.config.maxLevel;
    if (mon.level >= maxLvl) return msgs;

    mon.xp += xpGain;
    while (mon.level < maxLvl && mon.xp >= this.save.xpForLevel(mon.level + 1)) {
      mon.level++;
      const st = this.save.computeStats(mon);
      mon.currentHp = st.maxHp;
      const sp = this.data.getSpecies(mon.speciesId);
      msgs.push(`⬆️ ¡${sp.name} subió a Nv.${mon.level}!`);

      // Check evolution
      if (sp.evo && mon.level >= sp.evo.level) {
        const oldName = sp.name;
        mon.speciesId = sp.evo.to;
        const newSp = this.data.getSpecies(mon.speciesId);
        const newSt = this.save.computeStats(mon);
        mon.currentHp = newSt.maxHp;
        this.registerPokedex(state, mon.speciesId, { seen: true, caught: true, shiny: mon.isShiny });
        msgs.push(`🌟 ¡${oldName} evolucionó a ${newSp.name}!`);
      }
    }
    return msgs;
  }

  tryCatch(state, ballId) {
    if (!this.activeBattle) return null;
    if (this.activeBattle.isBoss || this.activeBattle.isTrainer) {
      return { ended: false, caught: false, log: '¡No puedes capturar el Pokémon de otro entrenador!' };
    }
    if ((state.bag[ballId] || 0) <= 0) {
      return { ended: false, caught: false, log: `No te quedan ${ballId}. Compra más en la Tienda.` };
    }

    state.bag[ballId]--;
    const ballMeta = this.data.config.shopItems.find(i => i.id === ballId) || { catchMult: 1.0, name: 'Poké Ball' };
    const enemy = this.activeBattle.enemy;
    const eSp = this.data.getSpecies(enemy.speciesId);
    const eStats = this.save.computeStats(enemy);

    const hpFactor = (3 * eStats.maxHp - 2 * enemy.currentHp) / (3 * eStats.maxHp);
    const chance = Math.min(1.0, (eSp.catchRate / 255) * hpFactor * ballMeta.catchMult * 1.45);

    if (ballMeta.catchMult >= 255 || Math.random() < chance) {
      enemy.currentHp = eStats.maxHp;
      this.registerPokedex(state, enemy.speciesId, { seen: true, caught: true, shiny: enemy.isShiny });
      let dest = 'tu Equipo';
      if (state.team.length < 6) {
        state.team.push(enemy);
      } else {
        state.pc.push(enemy);
        dest = 'la Caja PC';
      }
      this.activeBattle = null;
      return {
        ended: true,
        caught: true,
        log: `🎉 ¡${enemy.isShiny ? '✨ ' : ''}${eSp.name} (Nv.${enemy.level}) capturado con ${ballMeta.name}! Enviado a ${dest}.`
      };
    }

    // Escaped ball -> enemy attacks
    const player = this.getLeadPokemon(state);
    let msg = `¡${eSp.name} se escapó de la ${ballMeta.name}!`;
    if (player) {
      const eMove = this.chooseBestMove(enemy, player);
      const eRes = this.calcDamage(enemy, player, eMove);
      player.currentHp = Math.max(0, player.currentHp - eRes.damage);
      msg += ` Te ataca con ${eMove.name} (-${eRes.damage} PS).`;
      if (player.currentHp <= 0 && !this.getLeadPokemon(state)) {
        this.healTeam(state);
        this.activeBattle = null;
        return { ended: true, caught: false, log: 'Tu equipo cayó y fue curado en el Centro Pokémon.' };
      }
    }
    this.activeBattle.log = msg;
    return { ended: false, caught: false, log: msg };
  }

  runAway() {
    if (!this.activeBattle) return null;
    this.activeBattle = null;
    return { ended: true, log: '🏃 Escapaste del combate sin problemas.' };
  }

  healTeam(state) {
    for (const mon of state.team) {
      const st = this.save.computeStats(mon);
      mon.currentHp = st.maxHp;
    }
  }
}
