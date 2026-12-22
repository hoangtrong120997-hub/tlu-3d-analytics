import AnalyticsDashboard from "./AnalyticsDashboard";
import analytics from "../lib/analytics";

export default function Home() {
  return <AnalyticsDashboard data={analytics} />;
}
