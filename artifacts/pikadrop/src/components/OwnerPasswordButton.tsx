import { useState, useEffect, useRef } from "react";
import { KeyRound, Copy, Check, RefreshCw } from "lucide-react";
import { useGenerateOwnerPassword } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

interface Props {
  isOwner: boolean | undefined;
}

function Countdown({ expiresAt }: { expiresAt: string }) {
  const [secsLeft, setSecsLeft] = useState(() =>
    Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000)),
  );
  useEffect(() => {
    if (secsLeft <= 0) return;
    const id = setInterval(() => {
      setSecsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [secsLeft]);
  const mins = Math.floor(secsLeft / 60);
  const secs = secsLeft % 60;
  const expired = secsLeft <= 0;
  return (
    <span className={expired ? "text-destructive" : "text-muted-foreground"}>
      {expired ? "Expired" : `${mins}:${secs.toString().padStart(2, "0")}`}
    </span>
  );
}

export function OwnerPasswordButton({ isOwner }: Props) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const generate = useGenerateOwnerPassword();
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sub-admins no longer need this button — the admin login page shows their
  // one-time code directly (OTP flow). This button is owner-only.
  if (!isOwner) return null;

  const data = generate.data;

  const handleOpen = () => {
    setOpen(true);
    if (!data) generate.mutate();
  };

  const handleRegenerate = () => {
    generate.reset();
    generate.mutate();
  };

  const handleCopy = async () => {
    if (!data?.password) return;
    await navigator.clipboard.writeText(data.password);
    setCopied(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  const handleClose = () => {
    setOpen(false);
    generate.reset();
    setCopied(false);
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="rounded-2xl gap-1.5 text-xs border-primary/40 text-primary"
        onClick={handleOpen}
      >
        <KeyRound className="w-3.5 h-3.5" />
        Admin password
      </Button>

      <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose(); }}>
        <DialogContent className="max-w-xs rounded-3xl text-center">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              One-time admin password
            </DialogTitle>
            <DialogDescription>
              Valid for 5 minutes, single use. Copy and paste into the admin login page.
            </DialogDescription>
          </DialogHeader>

          {generate.isPending && (
            <div className="py-6 text-muted-foreground text-sm">Generating…</div>
          )}

          {generate.isError && (
            <div className="py-4 text-destructive text-sm">
              Failed to generate. A previous code may still be active — wait for it to expire and try again.
            </div>
          )}

          {data && (
            <div className="flex flex-col items-center gap-4 pt-2">
              <div className="bg-muted rounded-2xl px-6 py-4 w-full">
                <p className="font-mono text-2xl font-bold tracking-widest select-all text-center">
                  {data.password}
                </p>
              </div>

              <div className="flex items-center gap-1 text-sm">
                <span className="text-muted-foreground">Expires in</span>
                <Countdown expiresAt={data.expiresAt} />
              </div>

              <div className="flex gap-2 w-full">
                <Button className="flex-1 rounded-2xl gap-1.5" onClick={handleCopy} variant="default">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? "Copied!" : "Copy"}
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="rounded-2xl"
                  onClick={handleRegenerate}
                  title="Generate a new password"
                >
                  <RefreshCw className="w-4 h-4" />
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
