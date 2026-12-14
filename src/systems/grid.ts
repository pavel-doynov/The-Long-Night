/** Walkability grid. Tile (x, y) covers world space [x, x+1) × [y, y+1). */
export class Grid {
  private readonly blocked: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.blocked = new Uint8Array(width * height);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  isWalkable(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.blocked[y * this.width + x] === 0;
  }

  /** Walkability of the tile containing a world-space point. */
  isWalkablePoint(x: number, y: number): boolean {
    return this.isWalkable(Math.floor(x), Math.floor(y));
  }

  setBlocked(x: number, y: number, blocked: boolean): void {
    if (this.inBounds(x, y)) this.blocked[y * this.width + x] = blocked ? 1 : 0;
  }

  /** Build a grid from rows of text: '#' is blocked, anything else is walkable. Handy in tests. */
  static fromAscii(rows: string[]): Grid {
    const g = new Grid(rows[0].length, rows.length);
    rows.forEach((row, y) => [...row].forEach((ch, x) => g.setBlocked(x, y, ch === '#')));
    return g;
  }
}
