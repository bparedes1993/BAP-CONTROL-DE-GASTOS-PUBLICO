import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource-variable/plus-jakarta-sans";
import "./styles.css";
import { engine } from "./lib/engine";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

engine.init().catch((e) => {
  console.error(e);
  engine.notify("No se pudo abrir el almacenamiento del navegador. Revisa que no esté en modo privado sin espacio.", "error");
});

if ("serviceWorker" in navigator && location.protocol === "https:") {
  addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("SW", e));
  });
}
