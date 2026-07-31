---
name: Telegram window type declaration
description: window.Telegram is not typed by default; the Telegram WebApp SDK loads via <script> without shipping TypeScript types.
---

## The rule
The global `window.Telegram` type is declared at `artifacts/pikadrop/src/types/telegram.d.ts`. This file must exist for any code that references `window.Telegram?.WebApp?.initData` or similar to typecheck correctly.

**Why:** The Telegram Mini App SDK is loaded via `<script src="https://telegram.org/js/telegram-web-app.js">` in index.html. It doesn't ship TypeScript types. Without the declaration file, TypeScript reports "Property 'Telegram' does not exist on type 'Window & typeof globalThis'".

**How to apply:** Any new file referencing `window.Telegram` will type-check correctly as long as `telegram.d.ts` exists. Do not duplicate the declaration. If Telegram adds new SDK methods, add them to this file.
