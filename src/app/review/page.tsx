import { Desk } from "@/desk/Desk";
import { sourceTraces } from "../../../scripts/source-traces";

export const metadata = { title: "Review desk" };

export default function Page() {
  return <Desk readings={sourceTraces()} />;
}
