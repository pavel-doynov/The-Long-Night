import soundCredits from '../public/sounds/CREDITS.md?raw';

/** One recording the game plays, and who made it. */
export interface SoundCredit {
  file: string;
  title: string;
  author: string;
  /** e.g. "CC0" or "CC BY 4.0". */
  licence: string;
  link: string;
}

/** Every recording, read from the table in `public/sounds/CREDITS.md`, so the two never disagree. */
export function readSoundCredits(markdown: string): SoundCredit[] {
  const out: SoundCredit[] = [];
  for (const line of markdown.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    // | file | title | author | licence | link |
    if (cells.length < 7 || !/\.(mp3|ogg|wav)$/.test(cells[1])) continue;
    const [, file, title, author, licence, link] = cells;
    out.push({ file, title, author, licence: licence.replace(/^\[([^\]]+)\]\(.*\)$/, '$1'), link });
  }
  return out;
}

export const SOUND_CREDITS = readSoundCredits(soundCredits);

/** Whether a licence asks for its author to be named where players can see it. */
export const needsCredit = (c: SoundCredit): boolean => /^CC BY/.test(c.licence);

/** The credits screen, as lines of text. Headings start with "#". */
export function creditLines(): string[] {
  const line = (c: SoundCredit) => `“${c.title}” by ${c.author}, ${c.licence}, ${c.link.replace(/^https?:\/\//, '')}`;
  return [
    '# Art',
    '3D models by Quaternius (quaternius.com):',
    'Universal Base Characters, Modular Character Outfits, Universal Animation Library,',
    'Bestiary, Medieval Village, Stylized Nature and Fantasy Props MegaKits, Animal Pack.',
    'Holiday Bits by Kay Lousberg (KayKit, kaylousberg.com).',
    '',
    '# Sounds',
    'Recordings from Freesound (freesound.org). Some are cut short, filtered or made quieter.',
    ...SOUND_CREDITS.filter(needsCredit).map(line),
    '',
    'Also, given freely to everyone (CC0), with thanks:',
    ...SOUND_CREDITS.filter((c) => !needsCredit(c)).map((c) => `“${c.title}” by ${c.author}`),
    '',
    '# Made with',
    'Phaser and three.js.',
  ];
}
