import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { initAnalytics } from "./lib/analytics";
import { initSentry } from "./lib/sentry";

initAnalytics();

createRoot(document.getElementById("root")!).render(<App />);

// Initialize Sentry monitoring asynchronously so observability never blocks initial paint
void initSentry();
