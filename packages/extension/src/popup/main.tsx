import { createRoot } from "react-dom/client";
import { Popup } from "./Popup.tsx";
import "./popup.css";

const prefersDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
document.documentElement.setAttribute("data-color-mode", prefersDark ? "dark" : "light");

const container = document.getElementById("root");
if (container) {
  createRoot(container).render(<Popup />);
}
