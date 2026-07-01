import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./index.css";

// NOTE: Unit 1 scaffold entry point. Unit 7 replaces App with the full
// HashRouter shell (Operational / Reporting / Admin tabs).
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
