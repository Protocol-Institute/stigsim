import { createRoot } from "react-dom/client";
import { trackUsage } from "./usage";
import SuperAnt from "./SuperAnt";

createRoot(document.getElementById("root")!).render(<SuperAnt usage={trackUsage()} />);
