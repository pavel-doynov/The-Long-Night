import type { SimEvent } from '../sim/world';
import type { SoundName } from './Sounds';

interface Heard {
  name: SoundName;
  /** Pitch, 1 being normal. */
  rate?: number;
}

/** What each kind of enemy sounds like when it notices you, strikes, and dies. */
const VOICES: Record<string, { alert?: SoundName; strike?: SoundName; death: SoundName }> = {
  wolf: { alert: 'howl', strike: 'bite', death: 'dieWolf' },
  snowman: { alert: 'grumble', strike: 'thump', death: 'dieSnow' },
  ghoul: { alert: 'moan', strike: 'claw', death: 'dieGhoul' },
  caroler: { alert: 'sing', strike: 'sing', death: 'dieCaroler' },
  imp: { alert: 'cackle', strike: 'claw', death: 'dieImp' },
  bishop: { death: 'bishopDown' },
};
const BISHOP_MOVES: Record<string, SoundName> = { volley: 'coalThrow', bash: 'slam', summon: 'summon', wave: 'fireWave' };

/** The sound that goes with something that happened, if any. `enemy` is the kind of enemy it happened to. */
export function soundOf(e: SimEvent, playerId: number, enemy?: string): Heard | null {
  const voice = enemy ? VOICES[enemy] : undefined;
  const only = (name?: SoundName): Heard | null => (name ? { name } : null);
  switch (e.type) {
    case 'castStart':
      return e.skill === 'iceShard' ? { name: 'shard' } : null;
    case 'nova':
      return { name: 'nova' };
    case 'storm':
      return { name: 'blizzard' };
    case 'shatter':
      return { name: 'shatter' };
    case 'impact':
      return e.kind === 'shard' ? { name: 'shardHit' } : e.kind === 'wave' ? null : { name: 'coalHit', rate: e.kind === 'note' ? 1.8 : 1 };
    case 'hit':
      return { name: e.actorId === playerId ? 'hurt' : 'thud' };
    case 'freeze':
      return { name: 'freeze' };
    case 'alert':
      return only(voice?.alert);
    case 'windup':
      return enemy === 'bishop' ? { name: 'charge' } : null;
    case 'strike':
      return only(e.move ? BISHOP_MOVES[e.move] : voice?.strike);
    case 'death':
      return e.kind === 'player' ? { name: 'fall' } : only(voice?.death);
    case 'bossWake':
      return { name: 'toll' };
    case 'bossRage':
      return { name: 'rage' };
    case 'summon':
      return { name: 'cackle' };
    case 'blast':
      return { name: 'blast', rate: e.radius > 1.8 ? 0.85 : 1.1 };
    case 'levelUp':
      return { name: 'levelUp' };
    case 'noMana':
      return { name: 'noMana' };
    case 'notReady':
    case 'nothingFrozen':
    case 'unknownSkill':
      return { name: 'notReady' };
    case 'unwrapStart':
      return { name: 'paper' };
    case 'unwrapped':
      return { name: ({ common: 'openCommon', magic: 'openMagic', rare: 'openRare', legendary: 'openLegendary' } as const)[e.rarity] };
    case 'coins':
      return { name: 'coins' };
    case 'pickup':
      return { name: 'pickup' };
    case 'bagFull':
      return { name: 'deny' };
    case 'frostbite':
      return { name: 'frostbite' };
    case 'lanternLit':
      return { name: 'ignite' };
    case 'lanternUse':
      return { name: 'click' };
    case 'travel':
      return { name: 'travel' };
    case 'respawn':
      return { name: 'rise' };
    default:
      return null;
  }
}
