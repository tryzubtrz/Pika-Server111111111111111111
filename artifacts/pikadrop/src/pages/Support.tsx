import { useState } from "react";
import { MessageCircle, CheckCircle2 } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useCreateSupportRequest } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

export default function SupportPage() {
  const { t } = useI18n();
  const { toast } = useToast();
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const create = useCreateSupportRequest();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 5) {
      toast({ title: t("support.minLength"), variant: "destructive" });
      return;
    }
    try {
      await create.mutateAsync({ data: { message: message.trim() } });
      setSent(true);
      setMessage("");
    } catch {
      toast({ title: t("support.errorMsg"), variant: "destructive" });
    }
  };

  return (
    <div className="flex-1 flex flex-col p-4 max-w-lg mx-auto w-full gap-6 pt-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-black tracking-tight">{t("support.title")}</h1>
        </div>
        <p className="text-sm text-muted-foreground">{t("support.subtitle")}</p>
      </div>

      {sent ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center py-12">
          <CheckCircle2 className="w-16 h-16 text-green-500" />
          <div className="space-y-1">
            <p className="text-lg font-bold">{t("support.success")}</p>
            <p className="text-sm text-muted-foreground">{t("support.successDetail")}</p>
          </div>
          <Button variant="outline" className="rounded-2xl mt-2" onClick={() => setSent(false)}>
            {t("support.newRequest")}
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <textarea
            className="w-full min-h-[180px] rounded-2xl border border-border/60 bg-card/40 backdrop-blur-xl px-4 py-3 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary placeholder:text-muted-foreground"
            placeholder={t("support.placeholder")}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={1000}
            disabled={create.isPending}
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{message.length}/1000</span>
            <Button type="submit" className="rounded-2xl px-6" disabled={create.isPending || message.trim().length < 5}>
              {create.isPending ? t("support.sending") : t("support.send")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
