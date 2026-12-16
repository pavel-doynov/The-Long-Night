import { SAVE_VERSION, type SaveGame, type Session } from './sim/session';

const KEY = 'the-long-night.save';
/** Seconds between saves while nothing special happens. */
const EVERY = 10;

/**
 * Keeps the running game in the browser's storage. It saves by itself every few seconds and
 * shortly after anything worth keeping. Without storage (a private window, or a game started
 * from a given seed) everything still works, it just isn't remembered.
 */
export class SaveStore {
  private session: Session | null = null;
  private left = EVERY;

  constructor(private readonly storage: Storage | null) {}

  /** The saved game, if there is one this version can read. */
  load(): SaveGame | null {
    try {
      const save = JSON.parse(this.storage?.getItem(KEY) ?? 'null') as SaveGame | null;
      return save?.version === SAVE_VERSION ? save : null;
    } catch (e) {
      console.warn('The saved game could not be read', e);
      return null;
    }
  }

  /** From now on this is the game to save. */
  follow(session: Session | null): void {
    this.session = session;
    this.left = EVERY;
  }

  tick(dt: number): void {
    if ((this.left -= dt) <= 0) this.write();
  }

  /** Something good happened: save within a second. */
  soon(): void {
    this.left = Math.min(this.left, 1);
  }

  write(): void {
    this.left = EVERY;
    if (!this.session || !this.storage) return;
    try {
      this.storage.setItem(KEY, JSON.stringify(this.session.save()));
    } catch (e) {
      console.warn('The game could not be saved', e);
    }
  }
}

/** The browser's storage, or null where it isn't allowed. */
export function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
