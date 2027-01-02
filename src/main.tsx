import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/geist";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./styles/storefront.css";
import { initSentry } from "./lib/sentry";
import { registerOfflineServiceWorker } from "./lib/offlinePassport";

createRoot(document.getElementById("root")!).render(<App />);

// Initialize Sentry monitoring asynchronously so observability never blocks initial paint
void initSentry();
registerOfflineServiceWorker();
