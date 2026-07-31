export type InvoiceStatus = "paid" | "cancelled" | "failed" | "pending";

interface TelegramWebAppInvoice {
  openInvoice: (url: string, callback: (status: InvoiceStatus) => void) => void;
}

function getWebApp(): TelegramWebAppInvoice | undefined {
  const w = window as unknown as Record<string, unknown>;
  const tg = w?.Telegram as Record<string, unknown> | undefined;
  return tg?.WebApp as TelegramWebAppInvoice | undefined;
}

export function isTelegramCheckoutAvailable(): boolean {
  const webApp = getWebApp();
  return typeof webApp?.openInvoice === "function";
}

/**
 * Open Telegram's native invoice UI and resolve with the final payment status.
 * Only "paid" means money was captured; the order is then finalized server-side
 * by the successful_payment webhook.
 */
export function openTelegramInvoice(url: string): Promise<InvoiceStatus> {
  return new Promise((resolve, reject) => {
    const webApp = getWebApp();
    if (!webApp || typeof webApp.openInvoice !== "function") {
      reject(new Error("Telegram checkout is not available"));
      return;
    }
    webApp.openInvoice(url, (status) => resolve(status));
  });
}
