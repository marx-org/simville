/** #58 guilds: membership caps, murder hard limits and invented spell rules (06 §6.4/6.9). */
export type GuildKind = 'handwerk' | 'haendler' | 'diebe' | 'nachtwache' | 'witwen' | 'kollegium';

export const GUILD_MAX_MEMBERS: Record<GuildKind, number> = {
  handwerk: 40,
  haendler: 9,
  diebe: 7,
  nachtwache: 12,
  witwen: 3,
  kollegium: 9,
};

/** Membership cannot exceed the guild cap. */
export function canAddGuildMember(kind: GuildKind, currentCount: number): boolean {
  return currentCount < GUILD_MAX_MEMBERS[kind];
}

/** Assassinengilde hard limits: population ≥60, victim age ≥18, at most one murder per year. */
export function canMurder(population: number, victimAge: number, murdersThisYear: number): boolean {
  return population >= 60 && victimAge >= 18 && murdersThisYear < 1;
}

export type SpellKind = 'irrlicht' | 'wachstum' | 'heilhand' | 'nebel' | 'regen' | 'gold' | 'liebe';
export type SpellContext = {
  night: boolean; dawn: boolean; full: boolean;
  season: 'spring' | 'summer' | 'autumn' | 'winter'; fasting: boolean; group: number;
};

/** Invented spell rules; gold/love can never be made. */
export function spellAllowed(kind: SpellKind, ctx: SpellContext): boolean {
  switch (kind) {
    case 'irrlicht': return ctx.night;
    case 'wachstum': return ctx.full && (ctx.season === 'spring' || ctx.season === 'summer');
    case 'heilhand': return ctx.fasting;
    case 'nebel': return ctx.dawn && (ctx.season === 'autumn' || ctx.season === 'winter');
    case 'regen': return ctx.full && ctx.group >= 3;
    case 'gold':
    case 'liebe': return false;
  }
}
