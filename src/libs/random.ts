// Seeded pseudo-random numbers. Filters draw random numbers only from `seeded(seed)`, so the same seed gives the same
// pixels in previews, in the worker and in macro replay; Math.random() only picks new seeds.

/** mulberry32: uniform floats in [0, 1); the same 32-bit seed gives the same sequence. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** A new seed for a dialog (0..65535: short enough to read and type). */
function randomSeed(): number {
    return Math.floor(Math.random() * 65536);
}

/** Raw input → seed: a whole number 0..2^32-1 (bad input → 0). */
function toSeed(raw: unknown): number {
    const n = Math.floor(Number(raw));
    return isFinite(n) && n > 0 ? Math.min(n, 4294967295) : 0;
}

export const random = { seeded, randomSeed, toSeed };
