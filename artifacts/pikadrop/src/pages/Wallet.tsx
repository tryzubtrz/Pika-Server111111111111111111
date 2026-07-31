import { useState } from "react";
import {
  Wallet as WalletIcon,
  ArrowDownToLine,
  ArrowUpFromLine,
  Gift,
  ShoppingBag,
  Plus,
  Undo2,
  Loader2,
} from "lucide-react";
import {
  useGetMyWallet,
  useCreateWalletTopup,
  useCreateWithdrawal,
  useExtendCryptoInvoice,
  getGetMyWalletQueryKey,
  type CreateCryptoInvoiceResponse,
  type WalletTransaction,
  type WalletTopupHistoryItem,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useI18n } from "../lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import CryptoPaymentSheet from "../components/CryptoPaymentSheet";

const MIN_TOPUP = 1;
const MIN_WITHDRAWAL = 10;

type ApiError = { status?: number; data?: { code?: string } | null } | null;

/** Build the payment-sheet invoice from a still-active pending top-up so the
 *  user can reopen the EXISTING invoice (same code/amount) instead of creating
 *  a new one — which would both hit the pending-invoice cap and orphan the
 *  original payment. */
function topupToInvoice(inv: WalletTopupHistoryItem): CreateCryptoInvoiceResponse | null {
  // Server-side `status` already reflects expiry at fetch time; don't also
  // compare against the client clock (skew could hide a still-valid invoice).
  // If it expires while the sheet is open, the status poll surfaces that.
  if (inv.status !== "pending" || !inv.code || !inv.address || inv.amountUsdt == null) {
    return null;
  }
  return {
    address: inv.address,
    amount: inv.amountUsdt,
    code: inv.code,
    network: inv.network,
    expiresAt: inv.expiresAt,
    fiatAmount: inv.amountUsd,
    fiatCurrency: "USD",
    referralDiscountPercent: 0,
  };
}

function txMeta(type: WalletTransaction["type"]) {
  switch (type) {
    case "topup":
      return { key: "wallet.txTopup", Icon: ArrowDownToLine };
    case "purchase":
      return { key: "wallet.txPurchase", Icon: ShoppingBag };
    case "referral":
      return { key: "wallet.txReferral", Icon: Gift };
    case "withdrawal":
      return { key: "wallet.txWithdrawal", Icon: ArrowUpFromLine };
    case "withdrawal_refund":
      return { key: "wallet.txRefund", Icon: Undo2 };
    default:
      return { key: "wallet.txRefund", Icon: WalletIcon };
  }
}

export default function Wallet() {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: wallet, isLoading } = useGetMyWallet();
  const topup = useCreateWalletTopup();
  const withdraw = useCreateWithdrawal();
  const extendInvoice = useExtendCryptoInvoice();

  const [topupOpen, setTopupOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawAddress, setWithdrawAddress] = useState("");
  const [network, setNetwork] = useState<"ton" | "tron">("tron");
  const [invoice, setInvoice] = useState<CreateCryptoInvoiceResponse | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const balance = wallet?.balanceUsd ?? 0;

  const refreshWallet = () =>
    queryClient.invalidateQueries({ queryKey: getGetMyWalletQueryKey() });

  /** Reopen a still-active pending top-up invoice (same code and amount). */
  const handleResumeTopup = (inv: WalletTopupHistoryItem) => {
    const existing = topupToInvoice(inv);
    if (existing) {
      setInvoice(existing);
      setSheetOpen(true);
    }
  };

  /** Re-open an expired unpaid top-up with a fresh payment window. */
  const handleRetryExpiredTopup = (code: string) => {
    extendInvoice.mutate(
      { code },
      {
        onSuccess: (fresh) => {
          setInvoice(fresh);
          setSheetOpen(true);
          refreshWallet();
        },
        onError: (err) => {
          const errCode = (err as ApiError)?.data?.code;
          toast({
            description:
              errCode === "too_many_pending"
                ? t("product.tooManyPending")
                : errCode === "rate_limited"
                  ? t("product.rateLimited")
                  : t("product.purchaseFailed"),
            variant: "destructive",
          });
        },
      },
    );
  };

  const handleTopup = () => {
    const amount = Number(topupAmount);
    if (!Number.isFinite(amount) || amount < MIN_TOPUP) {
      toast({
        description: t("wallet.topupMin").replace("{m}", String(MIN_TOPUP)),
        variant: "destructive",
      });
      return;
    }
    topup.mutate(
      { data: { network, amountUsd: amount } },
      {
        onSuccess: (inv) => {
          setTopupOpen(false);
          setTopupAmount("");
          setInvoice(inv);
          setSheetOpen(true);
        },
        onError: (err) => {
          const code = (err as ApiError)?.data?.code;
          toast({
            description:
              code === "too_many_pending"
                ? t("product.tooManyPending")
                : code === "rate_limited"
                  ? t("product.rateLimited")
                  : t("product.purchaseFailed"),
            variant: "destructive",
          });
        },
      },
    );
  };

  const handleWithdraw = () => {
    const amount = Number(withdrawAmount);
    if (!Number.isFinite(amount) || amount < MIN_WITHDRAWAL) {
      toast({
        description: t("wallet.withdrawMin").replace("{m}", String(MIN_WITHDRAWAL)),
        variant: "destructive",
      });
      return;
    }
    if (amount > balance) {
      toast({ description: t("wallet.insufficient"), variant: "destructive" });
      return;
    }
    if (!withdrawAddress.trim()) return;
    withdraw.mutate(
      { data: { network, amountUsd: amount, address: withdrawAddress.trim() } },
      {
        onSuccess: () => {
          setWithdrawOpen(false);
          setWithdrawAmount("");
          setWithdrawAddress("");
          refreshWallet();
          toast({ description: t("wallet.withdrawRequested") });
        },
        onError: (err) => {
          const code = (err as ApiError)?.data?.code;
          toast({
            description:
              code === "insufficient_balance"
                ? t("wallet.insufficient")
                : code === "bad_address"
                  ? t("wallet.withdrawAddress")
                  : t("product.purchaseFailed"),
            variant: "destructive",
          });
        },
      },
    );
  };

  const NetworkPicker = () => (
    <div className="flex gap-2">
      {(["tron", "ton"] as const).map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => setNetwork(n)}
          className={`flex-1 h-10 rounded-xl border text-sm font-bold uppercase tracking-wide transition-colors ${
            network === n
              ? "border-primary bg-primary/15 text-primary"
              : "border-border/50 bg-card text-muted-foreground"
          }`}
        >
          {n === "tron" ? "TRON" : "TON"}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex-1 flex flex-col px-4 pt-6">
      <h1 className="text-3xl font-display font-black tracking-tight text-primary mb-1">
        {t("wallet.title")}
      </h1>
      <p className="text-sm text-muted-foreground mb-5">{t("wallet.subtitle")}</p>

      <div className="rounded-2xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/30 p-5 text-center space-y-1">
        <WalletIcon className="w-7 h-7 text-primary mx-auto mb-1" />
        <p className="text-4xl font-display font-black text-primary tabular-nums">
          ${balance.toFixed(2)}
        </p>
        <p className="text-xs font-bold uppercase tracking-widest text-primary/80">
          {t("wallet.balance")}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-4">
        <Button className="h-12 gap-2 font-bold" onClick={() => setTopupOpen(true)}>
          <Plus className="w-4 h-4" />
          {t("wallet.topup")}
        </Button>
        <Button
          variant="outline"
          className="h-12 gap-2 font-bold"
          onClick={() => setWithdrawOpen(true)}
          disabled={balance < MIN_WITHDRAWAL}
        >
          <ArrowUpFromLine className="w-4 h-4" />
          {t("wallet.withdraw")}
        </Button>
      </div>

      {!isLoading && wallet && wallet.topups.length > 0 && (
        <div className="mt-6">
          <p className="text-[10px] uppercase tracking-widest text-muted-foreground mb-2">
            {t("wallet.topups")}
          </p>
          <div className="flex flex-col gap-2">
            {wallet.topups.map((inv) => {
              const badge =
                inv.status === "paid"
                  ? { key: "wallet.stPaid", cls: "bg-primary/15 text-primary" }
                  : inv.status === "pending"
                    ? { key: "wallet.stPending", cls: "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400" }
                    : { key: "wallet.stExpired", cls: "bg-muted text-muted-foreground" };
              const resumable = topupToInvoice(inv) !== null;
              const retryable = inv.status === "expired" && !!inv.code;
              return (
                <div
                  key={inv.id}
                  className="rounded-xl bg-card border border-border/50 p-3 space-y-2"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center bg-primary/10 text-primary">
                      <ArrowDownToLine className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        ${inv.amountUsd.toFixed(2)} · {inv.network.toUpperCase()}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(inv.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${badge.cls}`}>
                      {t(badge.key)}
                    </span>
                  </div>
                  {resumable && (
                    <Button
                      size="sm"
                      className="w-full h-9 rounded-lg font-bold"
                      onClick={() => handleResumeTopup(inv)}
                    >
                      {t("purchases.resume")}
                    </Button>
                  )}
                  {retryable && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full h-9 rounded-lg font-bold gap-2"
                      onClick={() => handleRetryExpiredTopup(inv.code!)}
                      disabled={extendInvoice.isPending}
                    >
                      {extendInvoice.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                      {t("purchases.retry")}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-6 pb-6">
        <p className="text-[10px] uppercase tracking-widest text-muted-foreground mb-2">
          {t("wallet.history")}
        </p>
        {isLoading ? (
          <p className="text-muted-foreground font-mono text-sm py-6 text-center">
            {t("admin.loading")}
          </p>
        ) : !wallet || wallet.transactions.length === 0 ? (
          <p className="text-muted-foreground font-mono text-sm py-6 text-center">
            {t("wallet.empty")}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {wallet.transactions.map((tx) => {
              const { key, Icon } = txMeta(tx.type);
              const credit = tx.amountUsd >= 0;
              return (
                <div
                  key={tx.id}
                  className="flex items-center gap-3 rounded-xl bg-card border border-border/50 p-3"
                >
                  <div
                    className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center ${
                      credit ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{t(key)}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(tx.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span
                    className={`font-mono font-bold tabular-nums text-sm ${
                      credit ? "text-primary" : "text-foreground"
                    }`}
                  >
                    {credit ? "+" : "−"}${Math.abs(tx.amountUsd).toFixed(2)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Top-up dialog */}
      <Dialog open={topupOpen} onOpenChange={setTopupOpen}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-display font-black">
              {t("wallet.topupTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[11px] uppercase tracking-widest text-muted-foreground">
                {t("wallet.topupAmount")}
              </label>
              <Input
                type="number"
                min={MIN_TOPUP}
                step="1"
                inputMode="decimal"
                value={topupAmount}
                onChange={(e) => setTopupAmount(e.target.value)}
                placeholder="10"
              />
            </div>
            <NetworkPicker />
            <Button
              className="w-full h-12 rounded-xl font-bold gap-2"
              onClick={handleTopup}
              disabled={topup.isPending || !topupAmount}
            >
              {topup.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              {t("wallet.topupContinue")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Withdraw dialog */}
      <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-display font-black">
              {t("wallet.withdrawTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-[11px] uppercase tracking-widest text-muted-foreground">
                {t("wallet.withdrawAmount")}
              </label>
              <Input
                type="number"
                min={MIN_WITHDRAWAL}
                step="1"
                inputMode="decimal"
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder={String(MIN_WITHDRAWAL)}
              />
            </div>
            <NetworkPicker />
            <div className="space-y-1.5">
              <label className="text-[11px] uppercase tracking-widest text-muted-foreground">
                {t("wallet.withdrawAddress")}
              </label>
              <Input
                type="text"
                value={withdrawAddress}
                onChange={(e) => setWithdrawAddress(e.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="font-mono text-xs"
              />
            </div>
            <Button
              className="w-full h-12 rounded-xl font-bold gap-2"
              onClick={handleWithdraw}
              disabled={withdraw.isPending || !withdrawAmount || !withdrawAddress.trim()}
            >
              {withdraw.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              {t("wallet.withdrawSubmit")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <CryptoPaymentSheet
        invoice={invoice}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onPaid={refreshWallet}
      />
    </div>
  );
}
