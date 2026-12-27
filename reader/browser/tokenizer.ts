// The pinned tokenizer is byte-level BPE. Its vocabulary and 100,000 merge
// ranks come from tokenizer.json. Special IDs are inserted by the template.
const pieces =
  /(?:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}{1,3}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/giu;
const chars: string[] = [];
const bytes = new Map<string, number>();
for (let i = 0, escaped = 256; i < 256; i++) {
  const printable = (i >= 33 && i <= 126) || (i >= 161 && i <= 172) || i >= 174;
  chars[i] = String.fromCodePoint(printable ? i : escaped++);
  bytes.set(chars[i], i);
}
const encoder = new TextEncoder();
// A generated U+FEFF is vocabulary content, even at the start of an answer.
// Preserve it in the raw trace just as Hugging Face's byte-level decoder does.
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

export class Tokenizer {
  private vocab: Record<string, number>;
  private tokens: string[] = [];
  private ranks = new Map<string, number>();
  private skip = new Set<number>();

  constructor(source: Uint8Array) {
    const { model, added_tokens } = JSON.parse(decoder.decode(source));
    if (model.type !== "BPE" || model.merges.length !== 100000) throw Error("Unexpected tokenizer");
    this.vocab = model.vocab;
    for (const [s, n] of Object.entries(this.vocab)) this.tokens[n] = s;
    for (const [rank, [a, b]] of model.merges.entries()) this.ranks.set(a + " " + b, rank);
    for (const { content, id, special } of added_tokens) {
      this.tokens[id] = content;
      if (special) this.skip.add(id);
    }
  }

  encode(source: string): number[] {
    const ids: number[] = [];
    for (const match of source.matchAll(pieces)) {
      let seq = Array.from(encoder.encode(match[0]), (n) => chars[n]);
      while (seq.length > 1) {
        let best = Infinity,
          next = -1;
        for (let i = 0; i + 1 < seq.length; i++) {
          const rank = this.ranks.get(seq[i] + " " + seq[i + 1]);
          if (rank !== undefined && rank < best) {
            best = rank;
            next = i;
          }
        }
        if (next < 0) break;
        const a = seq[next],
          b = seq[next + 1];
        const out: string[] = [];
        for (let i = 0; i < seq.length; i++) {
          if (seq[i] === a && seq[i + 1] === b) {
            out.push(a + b);
            i++;
          } else out.push(seq[i]);
        }
        seq = out;
      }
      for (const token of seq) {
        if (!Object.hasOwn(this.vocab, token)) throw Error("Missing vocabulary entry");
        ids.push(this.vocab[token]);
      }
    }
    return ids;
  }

  prompt(text: string) {
    return [
      100264,
      ...this.encode("user\n" + text),
      100265,
      198,
      100264,
      ...this.encode("assistant\n"),
    ];
  }

  decode(ids: number[]) {
    const out: number[] = [];
    for (const id of ids) {
      if (this.skip.has(id)) continue;
      for (const ch of this.tokens[id]) {
        const b = bytes.get(ch);
        if (b === undefined) throw Error("Invalid output token");
        out.push(b);
      }
    }
    return decoder.decode(Uint8Array.from(out));
  }
}
