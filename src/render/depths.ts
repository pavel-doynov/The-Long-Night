/** Draw order. Things standing in the world use their own depth, between groundFx and fog. */
export const DEPTH = {
  ground: 0,
  footprint: 1,
  groundFx: 2,
  fog: 900_000,
  lights: 910_000,
  snow: 920_000,
  vignette: 930_000,
  labels: 939_000,
  bars: 940_000,
  text: 941_000,
  debug: 10_000_000,
};
