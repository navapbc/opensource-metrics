import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./index.css";

const root = document.getElementById("root")!;

// Clickjacking guard: a <meta> CSP cannot enforce frame-ancestors, and GitHub
// Pages can't emit response headers, so this runtime check is the only
// protection for the admin token field / Save button against overlay attacks.
// Refuse to render inside a cross-origin frame.
if (window.top !== window.self) {
  root.textContent =
    "This dashboard cannot be displayed inside a frame for security reasons. Open it directly.";
} else {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
