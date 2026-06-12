// ~500KB of lorem-ish text. Pre-baked so we can show real compression numbers
// in the UI without recomputing on every render.
const LOREM =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit. " +
  "Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. " +
  "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris " +
  "nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in " +
  "reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla " +
  "pariatur. Excepteur sint occaecat cupidatat non proident, sunt in " +
  "culpa qui officia deserunt mollit anim id est laborum. ";

export function buildPayload(targetBytes = 500_000): {
  meta: { id: string; createdAt: string };
  blob: string;
} {
  const repeat = Math.ceil(targetBytes / LOREM.length);
  return {
    meta: {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    },
    blob: LOREM.repeat(repeat).slice(0, targetBytes),
  };
}
