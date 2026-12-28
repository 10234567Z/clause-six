import { browserReports } from "../../../scripts/browser-reports";
import { sourceTraces } from "../../../scripts/source-traces";
import { ReportChecker } from "./ReportChecker";

export const metadata = { title: "Check a saved report" };

export default function Page() {
  return <ReportChecker readings={sourceTraces()} runs={browserReports()} />;
}
