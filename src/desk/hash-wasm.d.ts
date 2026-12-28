// The package's root dynamic import would ship all 22 Wasm modules.
// This entry point contains only the SHA-256 implementation.
declare module "hash-wasm/dist/sha256.umd.min.js" {
  const wasm: Pick<typeof import("hash-wasm"), "sha256" | "createSHA256">;
  export default wasm;
}
