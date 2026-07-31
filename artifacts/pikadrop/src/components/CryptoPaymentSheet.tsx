import React, { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Copy, Check, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";
import {
  useGetCryptoPaymentStatus,
  useCancelActiveOrder,
  getGetActiveOrdersQueryKey,
  type CreateCryptoInvoiceResponse,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useI18n } from "../lib/i18n";

interface Props {
  invoice: CreateCryptoInvoiceResponse | null;
  open: boolean;
  onClose: () => void;
  /** Called once when the payment is confirmed on-chain. */
  onPaid: () => void;
  /** Called after the buyer cancels the pending payment so they can choose another method. */
  onCancelled?: () => void;
}

function useCountdown(expiresAt: string | undefined, active: boolean): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!expiresAt || !active) return;
    const target = new Date(expiresAt).getTime();
    const tick = () => setLeft(Math.max(0, Math.floor((target - Date.now()) / 1000)));
    tick();
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [expiresAt, active]);
  return left;
}

export default function CryptoPaymentSheet({ invoice, open, onClose, onPaid, onCancelled }: Props) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const cancelOrder = useCancelActiveOrder();
  const [copied, setCopied] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const paidFired = useRef(false);

  const secondsLeft = useCountdown(invoice?.expiresAt, open);

  const code = invoice?.code ?? "";
  const { data: status } = useGetCryptoPaymentStatus(code, {
    query: {
      queryKey: ["crypto-payment-status", code],
      enabled: open && Boolean(code),
      refetchInterval: (q) => (q.state.data?.status === "pending" ? 4000 : false),
    },
  });

  const paid = status?.status === "paid";
  const expired = status?.status === "expired" || (secondsLeft <= 0 && !paid);

  useEffect(() => {
    if (paid && !paidFired.current) {
      paidFired.current = true;
      onPaid();
    }
  }, [paid, onPaid]);

  useEffect(() => {
    if (open) paidFired.current = false;
  }, [open, invoice?.code]);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const handleCancel = async () => {
    if (!invoice?.code || cancelling) return;
    setCancelling(true);
    try {
      await cancelOrder.mutateAsync({ code: invoice.code });
      queryClient.invalidateQueries({ queryKey: getGetActiveOrdersQueryKey() });
      onClose();
      onCancelled?.();
    } catch {
      // If the cancel fails (e.g. already expired), just close and refresh
      queryClient.invalidateQueries({ queryKey: getGetActiveOrdersQueryKey() });
      onClose();
      onCancelled?.();
    } finally {
      setCancelling(false);
    }
  };

  if (!invoice) return null;

  const isTron = invoice.network === "tron";
  const networkLabel = isTron ? "TRON" : "TON";

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  const Row = ({ label, value, copyKey }: { label: string; value: string; copyKey: string }) => (
    <div className="rounded-xl bg-card border border-border/50 p-3 space-y-1">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        <span className="font-mono text-sm break-all flex-1">{value}</span>
        <button
          onClick={() => copy(value, copyKey)}
          className="shrink-0 w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary"
          aria-label={t("pay.copy")}
        >
          {copied === copyKey ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm rounded-2xl">
        {paid ? (
          <div className="flex flex-col items-center text-center py-4 space-y-3">
            <CheckCircle2 className="w-14 h-14 text-primary" />
            <DialogHeader>
              <DialogTitle className="text-xl font-display font-black">{t("pay.success")}</DialogTitle>
            </DialogHeader>
            <Button className="w-full h-12 rounded-xl font-bold" onClick={onClose}>
              {t("pay.done")}
            </Button>
          </div>
        ) : expired ? (
          <div className="flex flex-col items-center text-center py-4 space-y-3">
            <AlertTriangle className="w-14 h-14 text-red-500" />
            <DialogHeader>
              <DialogTitle className="text-lg font-display font-black">{t("pay.expired")}</DialogTitle>
            </DialogHeader>
            <Button variant="outline" className="w-full h-12 rounded-xl font-bold" onClick={onClose}>
              {t("pay.close")}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <DialogHeader className="space-y-1">
              <DialogTitle className="text-xl font-display font-black">{t("pay.title")}</DialogTitle>
              <p className="text-xs text-muted-foreground">
                {isTron ? t("pay.subtitleTron") : t("pay.subtitle")}
              </p>
            </DialogHeader>

            <div className="flex items-baseline justify-between rounded-xl bg-primary/10 px-3 py-2.5">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-primary/80">{t("pay.amount")}</p>
                <p className="font-mono text-2xl font-black text-primary">{invoice.amount} USDT</p>
              </div>
              <span className="text-[10px] font-mono text-muted-foreground">
                {t("pay.network")}: {networkLabel}
              </span>
            </div>

            {typeof invoice.referralDiscountPercent === "number" &&
              invoice.referralDiscountPercent > 0 && (
                <div className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-center">
                  <p className="text-xs font-bold text-primary">
                    {t("product.referralApplied").replace(
                      "{p}",
                      String(invoice.referralDiscountPercent),
                    )}
                  </p>
                </div>
              )}

            <Row label={t("pay.address")} value={invoice.address} copyKey="addr" />

            {isTron ? (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-200/90 leading-relaxed">{t("pay.exactWarn")}</p>
              </div>
            ) : (
              <>
                <Row label={t("pay.comment")} value={invoice.code} copyKey="code" />
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-200/90 leading-relaxed">{t("pay.commentWarn")}</p>
                </div>
              </>
            )}

            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin" />
                {t("pay.waiting")}
              </span>
              <span className="font-mono font-bold tabular-nums">
                {t("pay.timeLeft")}: {mm}:{ss}
              </span>
            </div>
            <p className="text-[11px] text-center text-muted-foreground">{t("pay.autoConfirm")}</p>
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-muted-foreground hover:text-destructive text-xs"
              onClick={handleCancel}
              disabled={cancelling}
            >
              {cancelling ? (
                <><Loader2 className="w-3 h-3 animate-spin mr-1" />{t("pay.cancelling")}</>
              ) : (
                t("pay.cancelAndChoose")
              )}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
