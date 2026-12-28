import type { Pair, Task } from "../../src/reading/protocol.ts";

export type LoadPhase = "download" | "verify" | "vision" | "prefix" | "prompt" | "decode";
export type Request =
  | { kind: "size" | "remove" }
  | { kind: "init"; files?: File[] }
  | {
      kind: "read";
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
      fields: { task: Task; question: string }[];
    };
export type Reply =
  | { kind: "size"; bytes: number | null; removed?: false }
  | { kind: "size"; bytes: 0; removed: true }
  | { kind: "ready"; kernel: string }
  | { kind: "progress"; phase: LoadPhase; done: number; total: number; index: number }
  | { kind: "result"; pairs: Pair[]; seconds: number; prefixCached: boolean; rgbSha256: string }
  | { kind: "failure"; reason: string };
