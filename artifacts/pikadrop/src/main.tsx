import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const telegram = (
  window as unknown as {
    Telegram?: {
      WebApp?: { ready: () => void; expand: () => void; disableVerticalSwipes?: () => void };
    };
  }
).Telegram?.WebApp;
if (telegram) {
  telegram.ready();
  telegram.expand();
  telegram.disableVerticalSwipes?.();
}

createRoot(document.getElementById("root")!).render(<App />);
