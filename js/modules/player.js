import { db } from '../firebase.js';
import { doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { collection, query, orderBy, limit, getDocs } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import { RenderUI } from '../ui/render.js';
import { GAME_CONFIG } from '../data/gameConfig.js';
import { GreatSage } from './greatsage.js';

export let PlayerState = null;

function generatePlayerTag() {
    return '#' + Math.floor(Math.random() * 16777215).toString(16).toUpperCase().padStart(4, '0');
}

export async function initPlayer(uid) {
    const playerRef = doc(db, "player_core", uid);
    const playerSnap = await getDoc(playerRef);

    if (playerSnap.exists()) {
        PlayerState = playerSnap.data();
        let needsUpdate = false;
        if (!PlayerState.inventory) { PlayerState.inventory = { 'magicule_potion': 3 }; needsUpdate = true; }
        if (!PlayerState.subordinates) { PlayerState.subordinates = []; needsUpdate = true; }
        if (PlayerState.current_zone === undefined) { PlayerState.current_zone = 1; PlayerState.zone_progress = 0; needsUpdate = true; }
        if (PlayerState.wallet === undefined) { PlayerState.wallet = 0; needsUpdate = true; }
        if (!PlayerState.upgrades) { PlayerState.upgrades = {}; needsUpdate = true; }
        if (!PlayerState.active_buff) { PlayerState.active_buff = { turns: 0, effect: 1 }; needsUpdate = true; }
        if (!PlayerState.expedition_zone) { PlayerState.expedition_zone = 1; needsUpdate = true; }
        if (PlayerState.rank === undefined) { PlayerState.rank = 0; needsUpdate = true; }
        if (!PlayerState.equipment) { PlayerState.equipment = { weapon: null, armor: null, accessory: null }; needsUpdate = true; }
        if (PlayerState.highest_zone === undefined) { PlayerState.highest_zone = PlayerState.current_zone || 1; needsUpdate = true; }
        if (PlayerState.auto_advance === undefined) { PlayerState.auto_advance = true; needsUpdate = true; }
        if (!PlayerState.quests) { PlayerState.quests = []; needsUpdate = true; }
        if (PlayerState.has_seen_tutorial === undefined) { PlayerState.has_seen_tutorial = false; needsUpdate = true; }
        if (!PlayerState.player_tag) { PlayerState.player_tag = generatePlayerTag(); needsUpdate = true; }
        
        if (!PlayerState.last_village_update) { PlayerState.last_village_update = Date.now(); needsUpdate = true; }
        if (needsUpdate) await setDoc(playerRef, PlayerState, { merge: true });
    } else {
        PlayerState = {
            isNamed: false, name: "Slime", level: 1, exp_current: 0, rank: 0,
            hp_current: GAME_CONFIG.STARTING_STATS.HP, hp_max: GAME_CONFIG.STARTING_STATS.HP,
            mp_current: GAME_CONFIG.STARTING_STATS.MP, mp_max: GAME_CONFIG.STARTING_STATS.MP,
            defense_modifier: 1, current_form: 'slime', unlocked_forms: ['slime'],
            inventory: { 'magicule_potion': 3 }, equipment: { weapon: null, armor: null, accessory: null }, subordinates: [], last_village_update: Date.now(),
            current_zone: 1, zone_progress: 0, highest_zone: 1, auto_advance: true, wallet: 0, upgrades: {}, active_buff: { turns: 0, effect: 1 }, expedition_zone: 1,
            quests: [], has_seen_tutorial: false, player_tag: generatePlayerTag()
        };
        await setDoc(playerRef, PlayerState);
    }
    
    RenderUI.updateHUD(PlayerState);
    RenderUI.updateZoneUI(PlayerState.current_zone);
}

// NOVO: Função para buscar o Top 50 Global no Firebase
export async function getLeaderboard() {
    try {
        const playersRef = collection(db, "player_core");
        // Ordena por Nível decrescente e limita aos 50 melhores
        const q = query(playersRef, orderBy("rank", "desc"), limit(200));
        const snapshot = await getDocs(q);
        
        let leaderboard = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            leaderboard.push({
                name: data.name || "Slime",
                tag: data.player_tag || "#----",
                level: data.level || 1,
                rank: data.rank || 0
            });
        });
        return leaderboard.sort((a, b) => b.rank - a.rank || b.level - a.level).slice(0, 50);
    } catch (e) {
        console.error("Erro ao buscar o Ranking: ", e);
        return [];
    }
}

export async function addExperience(playerId, amount) {
    PlayerState.exp_current += amount;
    let expNeeded = Math.floor(GAME_CONFIG.LEVEL_CURVE.base_exp * Math.pow(GAME_CONFIG.LEVEL_CURVE.multiplier, PlayerState.level - 1));
    let leveledUp = false;

    while (PlayerState.exp_current >= expNeeded) {
        PlayerState.exp_current -= expNeeded;
        PlayerState.level += 1;
        PlayerState.hp_max += 10;
        PlayerState.mp_max += 5;
        PlayerState.hp_current = PlayerState.hp_max;
        PlayerState.mp_current = PlayerState.mp_max;
        leveledUp = true;
        expNeeded = Math.floor(GAME_CONFIG.LEVEL_CURVE.base_exp * Math.pow(GAME_CONFIG.LEVEL_CURVE.multiplier, PlayerState.level - 1));
        GreatSage.pushHint(`Evolução. Nível atual: ${PlayerState.level}.`, 1, `lvlup_${PlayerState.level}`);
    }

    await setDoc(doc(db, "player_core", playerId), { 
        level: PlayerState.level, exp_current: PlayerState.exp_current,
        hp_max: PlayerState.hp_max, mp_max: PlayerState.mp_max,
        hp_current: PlayerState.hp_current, mp_current: PlayerState.mp_current
    }, { merge: true });

    if(leveledUp) RenderUI.log(`LEVEL UP! Energias restauradas.`, "heal");
    RenderUI.updateHUD(PlayerState);
}

export function getExpNeededForNextLevel() {
    return Math.floor(GAME_CONFIG.LEVEL_CURVE.base_exp * Math.pow(GAME_CONFIG.LEVEL_CURVE.multiplier, PlayerState.level - 1));
}

export async function executeRankUp(playerId) {
    const nextRank = PlayerState.rank + 1;
    const rankData = GAME_CONFIG.RANKS[nextRank];
    if (!rankData || PlayerState.level < rankData.req_lvl) return;

    PlayerState.rank = nextRank;
    PlayerState.level = 1;
    PlayerState.exp_current = 0;
    
    const mult = rankData.stat_mult;
    PlayerState.hp_max = GAME_CONFIG.STARTING_STATS.HP * mult;
    PlayerState.mp_max = GAME_CONFIG.STARTING_STATS.MP * mult;
    PlayerState.hp_current = PlayerState.hp_max;
    PlayerState.mp_current = PlayerState.mp_max;

    await setDoc(doc(db, "player_core", playerId), { 
        rank: PlayerState.rank, level: 1, exp_current: 0,
        hp_max: PlayerState.hp_max, mp_max: PlayerState.mp_max,
        hp_current: PlayerState.hp_current, mp_current: PlayerState.mp_current
    }, { merge: true });

    if (nextRank === 2) {
        RenderUI.log(`<span style="color:#ffd700; font-weight:bold; text-shadow: 0 0 10px #ffd700;">《 AVISO DO SISTEMA 》 O indivíduo atingiu as condições requeridas. A Habilidade Única [Grande Sábio] evoluiu com sucesso para a Habilidade Final [Rei da Sabedoria, Raphael].</span>`, "sage");
    } else {
        RenderUI.log(`《 Anomalia Detectada 》 Evolução de Espécie Concluída. Você renasceu como: ${rankData.name}!`, "sage");
    }
    
    RenderUI.updateHUD(PlayerState);
}