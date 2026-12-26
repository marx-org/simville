import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CONTRACT_SCHEMAS } from '../src/generated/schemas.ts';
import { REFERENCE_GOD_ACTIONS, EXTENSION_GOD_ACTIONS } from '../src/god-actions.ts';
import { sampleFromSchema } from '../src/sample.ts';

const CATALOG_DIR = resolve(import.meta.dir, '../catalog');

const SITUATIONS: Record<string, { priority: number; en: string; pl: string; candidates: string[] }> = {
  MORNING_ROUTINE: { priority: 10, en: 'What does {name} do this morning?', pl: 'Co {name} robi tego ranka?', candidates: ['farm_field', 'bake_bread', 'chop_wood', 'burn_charcoal', 'mine_ore', 'smelt_iron', 'eat_bread', 'do_chores', 'visit_tavern', 'record_business'] },
  WORKDAY: { priority: 10, en: 'Does {name} work today or do something else?', pl: 'Czy {name} pracuje dziś, czy robi coś innego?', candidates: ['farm_field', 'chop_wood', 'burn_charcoal', 'mine_ore', 'smelt_iron', 'forge_item', 'bake_bread', 'tend_stall', 'serve_tavern', 'keep_watch', 'preach_service', 'help_neighbor', 'visit_tavern', 'wander', 'record_business'] },
  EVENING_FREE: { priority: 20, en: 'How does {name} spend the evening?', pl: 'Jak {name} spędza wieczór?', candidates: ['visit_tavern', 'attend_church', 'chat', 'do_chores', 'sleep', 'warm_up', 'rest_idle'] },
  HUNGRY_FOOD_AT_HAND: { priority: 5, en: '{name} is hungry and has bread. What now?', pl: '{name} jest głodny i ma chleb. Co teraz?', candidates: ['eat_bread', 'eat_food', 'eat_at_tavern', 'help_neighbor', 'steal', 'rest_idle'] },
  HUNGRY_NO_FOOD: { priority: 5, en: '{name} has no food. What does {name} do?', pl: '{name} nie ma jedzenia. Co robi {name}?', candidates: ['forage', 'eat_at_tavern', 'seek_advice', 'steal', 'help_neighbor', 'rest_idle'] },
  NEIGHBOR_STARVING: { priority: 6, en: '{target} is starving. Does {name} help?', pl: '{target} głoduje. Czy {name} pomaga?', candidates: ['gift', 'help_neighbor', 'report_to_council', 'rest_idle'] },
  SICK: { priority: 4, en: '{name} is ill.', pl: '{name} jest chory.', candidates: ['seek_healing', 'pick_herb', 'care_patient', 'attend_church', 'rest_idle'] },
  LONELY: { priority: 30, en: '{name} feels alone.', pl: '{name} czuje się samotny.', candidates: ['visit_tavern', 'attend_church', 'chat', 'court'] },
  BORED_RESTLESS: { priority: 30, en: '{name} is bored.', pl: '{name} się nudzi.', candidates: ['wander', 'explore_edge', 'argue', 'visit_tavern', 'observe_closely', 'test_well', 'bathe_river', 'stay_silent', 'place_ritual', 'acquire_ritual'] },
  CURIOUS_IDEA: { priority: 25, en: "{name} wonders whether '{claim}' is true.", pl: "{name} zastanawia się, czy '{claim}' jest prawdą.", candidates: ['run_test', 'tell_hypothesis', 'seek_advice', 'consult_chronicle', 'rest_idle'] },
  RUMOR_HEARD: { priority: 22, en: "{name} heard that '{claim}'. Does {name} believe it?", pl: "{name} słyszał, że '{claim}'. Czy {name} w to wierzy?", candidates: ['gossip', 'tell_hypothesis', 'lie', 'rest_idle'] },
  GRIEVANCE: { priority: 15, en: '{target} wronged {name}.', pl: '{target} skrzywdził {name}.', candidates: ['confront', 'report_to_council', 'forgive', 'apologize', 'argue', 'harm'] },
  TEMPTATION: { priority: 15, en: '{name} could take {item}.', pl: '{name} mógłby wziąć {item}.', candidates: ['steal', 'gift', 'persuade', 'rest_idle'] },
  FAITH_SIGHTING: { priority: 20, en: '{name} senses something at the forest edge.', pl: '{name} wyczuwa coś na skraju lasu.', candidates: ['explore_edge', 'worship_altar', 'wish_at_altar', 'attend_church', 'rest_idle'] },
  COUNCIL_VOTE: { priority: 8, en: 'The council debates: {motion}. How does {name} vote?', pl: 'Rada obradowuje: {motion}. Jak głosuje {name}?', candidates: ['attend_council', 'rest_idle'] },
  TAX_LEVIED: { priority: 8, en: 'A tax of {n} is due.', pl: 'Należy zapłacić podatek {n}.', candidates: ['pay_tax', 'refuse_tax', 'rest_idle'] },
  COURTSHIP: { priority: 25, en: '{name} cares for {target}.', pl: '{name} troszczy się o {target}.', candidates: ['court', 'propose_marriage', 'gift', 'rest_idle'] },
  STRANGER_ARRIVES: { priority: 20, en: 'A stranger, {stranger}, is in the village.', pl: 'We wsi jest obcy, {stranger}.', candidates: ['chat', 'confront', 'report_to_council', 'rest_idle'] },
  WHISPER_RECEIVED: { priority: 12, en: "A voice suggests: '{line}'.", pl: "Głos podpowiada: '{line}'.", candidates: ['persuade', 'confess', 'argue', 'rest_idle'] },
  FESTIVAL: { priority: 18, en: 'The village feast is on.', pl: 'We wsi trwa uczta.', candidates: ['join_festival', 'gossip', 'serve_tavern', 'rest_idle'] },
  WOLF_ALERT: { priority: 2, en: 'Wolves are near.', pl: 'Wilki są blisko.', candidates: ['join_hunt', 'hide_home', 'warn_neighbors', 'keep_watch', 'hunt_game'] },
  FLOOD_ALERT: { priority: 1, en: '{hazard} threatens the village.', pl: '{hazard} zagraża wsi.', candidates: ['help_neighbor', 'protect_stock', 'flee_home', 'warn_neighbors'] },
  FIRE_ALERT: { priority: 1, en: '{hazard} threatens the village.', pl: '{hazard} zagraża wsi.', candidates: ['help_neighbor', 'protect_stock', 'flee_home', 'warn_neighbors'] },
  NIGHT_DUTY: { priority: 12, en: 'Night watch: something stirs.', pl: 'Nocna straż: coś się porusza.', candidates: ['confront', 'warn_neighbors', 'keep_watch', 'search', 'rest_idle'] },
  HOUSE_UPKEEP: { priority: 14, en: '{name} should maintain the house.', pl: '{name} powinien zadbać o dom.', candidates: ['repair_house', 'do_chores', 'trade_market', 'rest_idle'] },
  TOOLS_WORN: { priority: 14, en: '{name} has worn tools.', pl: 'Narzędzia {name} są zużyte.', candidates: ['repair_tool', 'forge_item', 'trade_market', 'rest_idle'] },
  FOOD_PROVISIONING: { priority: 7, en: '{name} must provision food.', pl: '{name} musi zaopatrzyć się w żywność.', candidates: ['trade_market', 'eat_at_tavern', 'forage', 'rest_idle'] },
  PARENTING: { priority: 16, en: '{name} looks after a child.', pl: '{name} opiekuje się dzieckiem.', candidates: ['raise_child', 'comfort', 'seek_healing', 'gift', 'rest_idle'] },
  FAMILY_PLANNING: { priority: 26, en: '{name} considers starting a family.', pl: '{name} rozważa założenie rodziny.', candidates: ['propose_marriage', 'rest_idle'] },
  JOB_OFFER: { priority: 9, en: '{employer} offers {name} work.', pl: '{employer} oferuje {name} pracę.', candidates: ['trade_market', 'tend_stall', 'serve_tavern', 'keep_watch', 'rest_idle'] },
};

// Canonical UI keys from 15 §15.2.
const UI_KEYS: Record<string, [string, string]> = {
  'app.title': ['TheCity', 'TheCity'],
  'time.season.spring': ['Spring', 'Wiosna'],
  'time.season.summer': ['Summer', 'Lato'],
  'time.season.autumn': ['Autumn', 'Jesień'],
  'time.season.winter': ['Winter', 'Zima'],
  'topbar.population': ['Population', 'Ludność'],
  'topbar.mood': ['Mood', 'Nastrój'],
  'topbar.counters': ['Counters', 'Liczniki'],
  'topbar.clock': ['Clock', 'Zegar'],
  'topbar.speed': ['Speed', 'Szybkość'],
  'tab.now': ['Now', 'Teraz'],
  'tab.essence': ['Essence', 'Istota'],
  'tab.knowledge': ['Knowledge', 'Wiedza'],
  'tab.life': ['Life', 'Życie'],
  'need.hunger': ['Hunger', 'Głód'],
  'need.energy': ['Energy', 'Energia'],
  'need.loneliness': ['Loneliness', 'Samotność'],
  'need.curiosity': ['Thirst for knowledge', 'Pragnienie wiedzy'],
  'need.boredom': ['Boredom', 'Nuda'],
  'need.conscience': ['Conscience', 'Sumienie'],
  'axis.intentionality': ['Intentionality', 'Intencjonalność'],
  'axis.light': ['Light', 'Światło'],
  'axis.shadow': ['Shadow', 'Cień'],
  'panel.chronicle': ['Village Chronicle', 'Kronika wsi'],
  'panel.newspaper': ['Newspaper', 'Gazeta'],
  'panel.reports': ['Reports', 'Raporty'],
  'panel.overview': ['Overview', 'Przegląd'],
  'panel.godMode': ['God Mode', 'Tryb Boga'],
  'panel.map': ['Map', 'Mapa'],
  'action.pause': ['Pause / Resume', 'Pauza / Wznów'],
  'camera.high': ['High', 'Wysoka'],
  'mood.cheerful': ['Cheerful', 'Radośny'],
  'activity.working': ['works', 'pracuje'],
  'feeling.calm': ['feels calm', 'czuje spokój'],
  'chip.follower': ['Follower of {name}', 'Zwolennik {name}'],
  'chip.amulet': ['wears an amulet', 'nosi amulet'],
  'chip.luckyCharm': ['carries a lucky charm', 'nosi talizman'],
  'chip.belief': ['believes that {claim}', 'wierzy, że {claim}'],
  'profession.night_watchman': ['Night watchman', 'Nocny strażnik'],
  'chronicle.arrival': ['Arrival — Year {y}, Day {d}', 'Przybycie — Rok {y}, Dzień {d}'],
  'chronicle.note': ['Note — Year {y}, Day {d}', 'Notatka — Rok {y}, Dzień {d}'],
  'chronicle.dispute': ['Dispute — Year {y}, Day {d}', 'Spór — Rok {y}, Dzień {d}'],
  'calendar.year': ['Year {y}, Day {d} (of 360)', 'Rok {y}, Dzień {d} (z 360)'],
  'speed.effective': ['{req}× (eff. {eff}×)', '{req}× (rzecz. {eff}×)'],
  'god.section.nature': ['Nature & Village', 'Natura i Wieś'],
  'god.section.fate': ['Fate', 'Los'],
  'god.section.figures': ['Special Figures', 'Postacie Specjalne'],
  'god.section.angelDemon': ['Angel & Demon', 'Anioł i Demon'],
  'god.section.knowledge': ['Knowledge / Being', 'Wiedza / Istota'],
  'god.festival': ['Festival', 'Święto'],
  'god.flood': ['Flood', 'Powódź'],
  'god.newPastor': ['New Pastor', 'Nowy Proboszcz'],
  'god.sendAngel': ['Send Rafael', 'Poślij Rafaela'],
  'god.demonWhisper': ['Bartmäus whispers', 'Bartmäus szepcze'],
  'god.awakenBeing': ['Awaken the Being', 'Obudź Istotę'],
  'place.indoor': ['Inside the building', 'W budynku'],
  'place.conversations': ['Conversations inside', 'Rozmowy wewnątrz'],
  'place.passersby': ['Residents (outside)', 'Mieszkańcy (na zewnątrz)'],
  'place.history': ['House history', 'Historia domu'],
  'place.stock': ['Stock', 'Zapasy'],
  'place.recipe': ['Recipe', 'Przepis'],
  'visitor.ageNa': ['Age: not applicable', 'Wiek: nie dotyczy'],
  'visitor.bodyNa': ['Body needs: not applicable', 'Potrzeby cielesne: nie dotyczą'],
  'visitor.socialNa': ['Social needs active', 'Potrzeby społeczne aktywne'],
  'knowledge.knownBy': ['Known by {n}', 'Znane przez {n}'],
  'portfolio.supporters': ['Followers: {n} · Opponents: {m}', 'Zwolennicy: {n} · Przeciwnicy: {m}'],
};

const GOD_LABELS: Record<string, [string, string, GodSection]> = {
  crop_failure: ['Crop failure', 'Nieurodzaj', 'nature'],
  bad_weather: ['Bad weather', 'Zła pogoda', 'nature'],
  plague: ['Plague', 'Seuche / Zaraza', 'nature'],
  fine: ['Fine', 'Geldbuße / Grzywna', 'nature'],
  spawn_stranger: ['Stranger', 'Fremder / Obcy', 'nature'],
  festival: ['Festival', 'Święto', 'nature'],
  new_pastor: ['New Pastor', 'Nowy Proboszcz', 'nature'],
  fire: ['Fire', 'Brand / Pożar', 'fate'],
  wolves: ['Wolves', 'Wölfe / Wilki', 'fate'],
  merchant_caravan: ['Merchant caravan', 'Händlerzug / Karawana', 'fate'],
  itinerant_preacher: ['Itinerant preacher', 'Wanderprediger / Kaznodzieja', 'fate'],
  theft: ['Theft', 'Diebstahl / Kradzież', 'fate'],
  flood: ['Flood', 'Powódź', 'fate'],
  lost_child: ['Lost child', 'Kind verloren / Zaginione dziecko', 'fate'],
  tax_collector: ['Tax collector', 'Steuererheber / Poborca', 'fate'],
  inheritance: ['Inheritance', 'Erbschaft / Dziedzictwo', 'fate'],
  call_council: ['Village council', 'Dorfrat / Rada wsi', 'fate'],
  spawn_juggler: ['Juggler', 'Gaukler / Kuglarz', 'figures'],
  spawn_reckoner: ['Reckoner', 'Rechenmeister / Rachmistrz', 'figures'],
  spawn_philosopher: ['Philosopher', 'Philosoph / Filozof', 'figures'],
  spawn_astrologer: ['Astrologer', 'Sterndeuterin / Astrolog', 'figures'],
  send_angel: ['Send Rafael', 'Poślij Rafaela', 'angelDemon'],
  angel_act: ['Rafael acts', 'Rafael wirkt / Rafael działa', 'angelDemon'],
  send_demon: ['Send Bartmäus', 'Poślij Bartmäusa', 'angelDemon'],
  demon_whisper: ['Bartmäus whispers', 'Bartmäus szepcze', 'angelDemon'],
  awaken_being: ['Awaken the Being', 'Obudź Istotę', 'knowledge'],
  strengthen_being: ['Strengthen the Being', 'Wzmocnij Istotę', 'knowledge'],
  weaken_being: ['Weaken the Being', 'Osłab Istotę', 'knowledge'],
  set_season: ['Set season', 'Ustaw porę roku', 'extension'],
  grain_relief: ['Grain relief', 'Pomoc zbożowa', 'extension'],
  place_altar: ['Place altar', 'Postaw ołtarz', 'extension'],
  bless: ['Bless', 'Błogosław', 'extension'],
  curse: ['Curse', 'Przeklnij', 'extension'],
  levy_tax: ['Levy tax', 'Nałóż podatek', 'extension'],
};
type GodSection = 'nature' | 'fate' | 'figures' | 'angelDemon' | 'knowledge' | 'extension';

const humanize = (id: string): string => id.split('_').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');

function main(): void {
  const actionSchema = CONTRACT_SCHEMAS['ActionParamsMap'];
  const godSchema = CONTRACT_SCHEMAS['GodParamsMap'];
  if (actionSchema?.kind !== 'object' || godSchema?.kind !== 'object') throw new Error('Missing schemas');

  const templatesEn: Record<string, string> = {};
  const templatesPl: Record<string, string> = {};
  for (const [key, [en, pl]] of Object.entries(UI_KEYS)) {
    templatesEn[key] = en;
    templatesPl[key] = pl;
  }

  const actions: Record<string, unknown> = {};
  for (const [id, prop] of Object.entries(actionSchema.properties)) {
    const templateKey = `action.${id}`;
    const questionKey = `question.${id}`;
    templatesEn[templateKey] = humanize(id);
    templatesPl[templateKey] = humanize(id); // skeleton; authored Polish prose in P0a/P4a
    templatesEn[questionKey] = `What does {name} do with ${humanize(id).toLowerCase()}?`;
    templatesPl[questionKey] = `Co {name} robi z ${humanize(id).toLowerCase()}?`;
    actions[id] = {
      schema: `ActionParamsMap.${id}`,
      handler: id,
      questionKey,
      templateKey,
      phase: 4,
      defaultParams: sampleFromSchema(prop.schema, id),
    };
  }

  const godActions: Record<string, unknown> = {};
  for (const [id, prop] of Object.entries(godSchema.properties)) {
    const label = GOD_LABELS[id];
    if (!label) throw new Error(`Missing God label mapping for ${id}`);
    const [en, pl, section] = label;
    const templateKey = `god.${id}`;
    templatesEn[templateKey] = en;
    templatesPl[templateKey] = pl;
    godActions[id] = {
      section,
      extension: section === 'extension',
      schema: `GodParamsMap.${id}`,
      handler: id,
      templateKey,
      phase: 0,
      defaultParams: sampleFromSchema(prop.schema, id),
    };
  }

  const situations: Record<string, unknown> = {};
  for (const [id, def] of Object.entries(SITUATIONS)) {
    const questionKey = `question.situation.${id}`;
    templatesEn[questionKey] = def.en;
    templatesPl[questionKey] = def.pl;
    situations[id] = { questionKey, priority: def.priority, candidateActions: def.candidates };
  }

  mkdirSync(CATALOG_DIR, { recursive: true });
  const write = (name: string, data: unknown) =>
    writeFileSync(join(CATALOG_DIR, name), JSON.stringify(data, null, 2) + '\n');
  write('action-defs.json', actions);
  write('god-action-defs.json', godActions);
  write('situations.json', situations);
  write('templates.en.json', templatesEn);
  write('templates.pl.json', templatesPl);
  console.log(`Catalog built: ${Object.keys(actions).length} actions, ${REFERENCE_GOD_ACTIONS.length}+${EXTENSION_GOD_ACTIONS.length} God actions, ${Object.keys(situations).length} situations, ${Object.keys(templatesEn).length} en/pl keys`);
}

if (import.meta.main) main();
