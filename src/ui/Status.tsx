import { Check, Minus, Search } from "lucide-react";
import s from "./Status.module.css";
export function Status({ kind }: { kind: "accept" | "review" | "abstain" }) {
  const Icon = kind === "accept" ? Check : kind === "review" ? Search : Minus;
  return (
    <span className={`${s.label} ${s[kind]}`}>
      <Icon aria-hidden size={14} />
      {kind}
    </span>
  );
}
