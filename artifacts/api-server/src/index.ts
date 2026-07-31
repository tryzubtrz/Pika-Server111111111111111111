import app from "./app";
import { logger } from "./lib/logger";
import { registerBotCommands } from "./lib/adminPassword";
import { setTelegramWebhook } from "./lib/telegramPayments";
import { seedReceivingAddressFromEnv } from "./lib/tonPayments";
import { startTonPaymentPoller } from "./lib/tonPoller";
import { seedTronReceivingAddressFromEnv } from "./lib/tronPayments";
import { startTronPaymentPoller } from "./lib/tronPoller";
import { startScheduledPublishPoller } from "./lib/scheduledPublish";
import { startPickupPoller } from "./lib/pickupPoller";
import { startPickupReminderPoller } from "./lib/pickupReminder";
import { startSettingsCleanup } from "./lib/settingsCleanup";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  void setTelegramWebhook();
  void registerBotCommands();
  void (async () => {
    await seedReceivingAddressFromEnv();
    startTonPaymentPoller();
    await seedTronReceivingAddressFromEnv();
    startTronPaymentPoller();
  })();
  startScheduledPublishPoller();
  startPickupPoller();
  startPickupReminderPoller();
  startSettingsCleanup();
});
