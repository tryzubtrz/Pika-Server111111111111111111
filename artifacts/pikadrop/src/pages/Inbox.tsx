import React, { useState, useEffect, useRef, useCallback } from "react";
import { Send, Paperclip, Image, Trash2, X, Briefcase, MessageSquare } from "lucide-react";
import {
  useGetMyConversation,
  useListMyConversations,
  useListMyConversationMessages,
  useSendToMyConversation,
  useMarkMyConversationAsRead,
  useDeleteMyMessage,
  useRequestUploadUrl,
  type ChatMessage,
  type ConversationSummary,
} from "@workspace/api-client-react";
import { useI18n } from "../lib/i18n";
import { storageUrl } from "../lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const ALLOWED_FILE_TYPES = [...ALLOWED_IMAGE_TYPES, "application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
const MAX_SIZE = 10 * 1024 * 1024;

function MessageBubble({
  msg,
  onDelete,
  canDelete,
}: {
  msg: ChatMessage;
  onDelete?: (id: number) => void;
  canDelete?: boolean;
}) {
  const { t } = useI18n();
  const isUser = msg.senderRole === "user";
  const isDeleted = !!msg.deletedAt;

  const time = new Date(msg.createdAt).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className={`flex gap-2 ${isUser ? "flex-row-reverse" : "flex-row"} items-end group`}>
      <div
        className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm space-y-1 ${
          isUser
            ? "bg-primary text-primary-foreground rounded-br-sm"
            : "bg-card border border-border/50 text-foreground rounded-bl-sm"
        } ${isDeleted ? "opacity-40 italic" : ""}`}
      >
        {!isUser && (
          <p className="text-[10px] font-bold uppercase tracking-widest opacity-60">
            {t("inbox.adminLabel")}
          </p>
        )}
        {isDeleted ? (
          <p className="text-xs">{t("inbox.deleted")}</p>
        ) : (
          <>
            {msg.body && <p className="leading-relaxed whitespace-pre-wrap break-words">{msg.body}</p>}
            {msg.attachmentUrl && msg.attachmentType === "image" && (
              <img
                src={storageUrl(msg.attachmentUrl)}
                alt=""
                className="rounded-lg max-w-full max-h-48 object-contain cursor-pointer"
                onClick={() => window.open(storageUrl(msg.attachmentUrl!), "_blank")}
              />
            )}
            {msg.attachmentUrl && msg.attachmentType === "file" && (
              <a
                href={storageUrl(msg.attachmentUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline text-xs"
              >
                📎 {t("inbox.fileAttachment")}
              </a>
            )}
          </>
        )}
        <p className={`text-[10px] ${isUser ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
          {time}
        </p>
      </div>
      {canDelete && !isDeleted && onDelete && (
        <button
          type="button"
          onClick={() => onDelete(msg.id)}
          className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive p-1 shrink-0"
          title={t("inbox.deleteMsg")}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

function ConversationView({ conv, isGeneral }: { conv: ConversationSummary; isGeneral: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const [text, setText] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [attachmentType, setAttachmentType] = useState<"image" | "file" | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const { data: messages = [], refetch } = useListMyConversationMessages(conv.id);
  const sendMsg = useSendToMyConversation();
  const markRead = useMarkMyConversationAsRead();
  const deleteMsg = useDeleteMyMessage();
  const requestUpload = useRequestUploadUrl();

  useEffect(() => {
    const id = setInterval(refetch, 30000);
    return () => clearInterval(id);
  }, [refetch]);

  useEffect(() => {
    if (conv.unreadByUser > 0) {
      markRead.mutate(
        { id: conv.id },
        { onSuccess: () => queryClient.invalidateQueries() },
      );
    }
  }, [conv.id, conv.unreadByUser]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!e.target.files) return;
      e.target.value = "";
      if (!file) return;

      if (!ALLOWED_FILE_TYPES.includes(file.type)) {
        toast({ description: t("inbox.fileTypeError"), variant: "destructive" });
        return;
      }
      if (file.size > MAX_SIZE) {
        toast({ description: t("inbox.fileSizeError"), variant: "destructive" });
        return;
      }

      setUploading(true);
      try {
        const result = await new Promise<{ uploadURL: string; objectPath: string }>(
          (resolve, reject) => {
            requestUpload.mutate(
              {
                data: {
                  name: file.name,
                  size: file.size,
                  contentType: file.type,
                  prefix: "messages/",
                },
              },
              {
                onSuccess: (data) => resolve(data as { uploadURL: string; objectPath: string }),
                onError: reject,
              },
            );
          },
        );

        const uploadRes = await fetch(result.uploadURL, {
          method: "PUT",
          body: file,
          headers: { "Content-Type": file.type },
        });
        if (!uploadRes.ok) throw new Error("Upload failed");

        setAttachmentUrl(result.objectPath);
        setAttachmentType(ALLOWED_IMAGE_TYPES.includes(file.type) ? "image" : "file");
        setAttachmentName(file.name);
      } catch {
        toast({ description: t("inbox.uploadError"), variant: "destructive" });
      } finally {
        setUploading(false);
      }
    },
    [requestUpload, toast, t],
  );

  const handleSend = () => {
    if (!text.trim() && !attachmentUrl) return;

    sendMsg.mutate(
      {
        id: conv.id,
        data: {
          body: text.trim() || undefined,
          attachmentUrl: attachmentUrl ?? undefined,
          attachmentType: attachmentType ?? undefined,
        },
      },
      {
        onSuccess: () => {
          setText("");
          setAttachmentUrl(null);
          setAttachmentType(null);
          setAttachmentName(null);
          refetch();
          setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
        },
        onError: () => {
          toast({ description: t("inbox.sendError"), variant: "destructive" });
        },
      },
    );
  };

  const handleDelete = (id: number) => {
    deleteMsg.mutate(
      { messageId: id },
      { onSuccess: () => refetch() },
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 min-h-0">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <p className="text-muted-foreground text-sm text-center">{t("inbox.empty")}</p>
          </div>
        ) : (
          messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              msg={msg}
              canDelete={isGeneral && msg.senderRole === "user"}
              onDelete={isGeneral ? handleDelete : undefined}
            />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div className="shrink-0 border-t border-border/50 p-3 space-y-2 bg-card/50 backdrop-blur-sm">
        {attachmentUrl && (
          <div className="flex items-center gap-2 bg-primary/10 rounded-lg px-3 py-2">
            {attachmentType === "image" ? (
              <Image className="w-4 h-4 text-primary shrink-0" />
            ) : (
              <Paperclip className="w-4 h-4 text-primary shrink-0" />
            )}
            <p className="text-xs text-primary flex-1 truncate">{attachmentName}</p>
            <button
              type="button"
              onClick={() => { setAttachmentUrl(null); setAttachmentType(null); setAttachmentName(null); }}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div className="flex gap-2 items-end">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || !!attachmentUrl}
            className="shrink-0 w-9 h-9 flex items-center justify-center rounded-xl border border-border/50 text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors disabled:opacity-40"
            title={t("inbox.attach")}
          >
            {uploading ? (
              <span className="text-[9px] font-bold animate-pulse">···</span>
            ) : (
              <Paperclip className="w-4 h-4" />
            )}
          </button>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("inbox.placeholder")}
            className="flex-1 min-h-[36px] max-h-32 resize-none text-sm py-2"
            rows={1}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          <Button
            onClick={handleSend}
            size="icon"
            className="shrink-0 w-9 h-9"
            disabled={(!text.trim() && !attachmentUrl) || sendMsg.isPending}
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept={ALLOWED_FILE_TYPES.join(",")}
          className="hidden"
          onChange={handleFileChange}
        />
      </div>
    </div>
  );
}

export default function Inbox() {
  const { t } = useI18n();

  useGetMyConversation();

  const { data: conversations = [], refetch: refetchConvs } = useListMyConversations();
  const [selectedConvId, setSelectedConvId] = useState<number | null>(null);

  useEffect(() => {
    const id = setInterval(refetchConvs, 30000);
    return () => clearInterval(id);
  }, [refetchConvs]);

  useEffect(() => {
    if (conversations.length > 0 && selectedConvId === null) {
      const general = conversations.find((c) => c.type === "general") ?? conversations[0];
      setSelectedConvId(general.id);
    }
  }, [conversations, selectedConvId]);

  const selectedConv = conversations.find((c) => c.id === selectedConvId) ?? null;
  const hasMultiple = conversations.length > 1;

  function convLabel(conv: ConversationSummary) {
    if (conv.type === "job_application") return t("inbox.jobAppTab");
    return t("inbox.generalTab");
  }

  function ConvIcon({ type }: { type: string }) {
    if (type === "job_application") return <Briefcase className="w-3.5 h-3.5" />;
    return <MessageSquare className="w-3.5 h-3.5" />;
  }

  return (
    <div className="flex-1 flex flex-col h-full">
      <div className="shrink-0 px-4 pt-6 pb-3 border-b border-border/50">
        <h1 className="text-3xl font-display font-black tracking-tight text-primary">
          {t("inbox.title")}
        </h1>
        {!hasMultiple && (
          <p className="text-sm text-muted-foreground mt-0.5">{t("inbox.subtitle")}</p>
        )}
      </div>

      {hasMultiple && (
        <div className="shrink-0 flex gap-2 px-4 py-2 border-b border-border/50 overflow-x-auto">
          {conversations.map((conv) => {
            const isActive = conv.id === selectedConvId;
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => setSelectedConvId(conv.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-colors relative ${
                  isActive
                    ? "bg-primary text-primary-foreground"
                    : "bg-card border border-border/50 text-muted-foreground hover:text-foreground"
                }`}
              >
                <ConvIcon type={conv.type} />
                {convLabel(conv)}
                {conv.unreadByUser > 0 && !isActive && (
                  <span className="min-w-[16px] h-[16px] px-0.5 rounded-full bg-destructive text-destructive-foreground text-[9px] font-bold flex items-center justify-center">
                    {conv.unreadByUser > 9 ? "9+" : conv.unreadByUser}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {selectedConv ? (
        <ConversationView
          key={selectedConv.id}
          conv={selectedConv}
          isGeneral={selectedConv.type === "general"}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground text-sm">{t("admin.loading")}</p>
        </div>
      )}
    </div>
  );
}
