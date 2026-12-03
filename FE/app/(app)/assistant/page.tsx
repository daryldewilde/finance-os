"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Tooltip from "@mui/material/Tooltip";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import AttachFileIcon from "@mui/icons-material/AttachFile";
import ClearIcon from "@mui/icons-material/Clear";
import HistoryIcon from "@mui/icons-material/History";
import AddIcon from "@mui/icons-material/Add";
import AutoAwesomeOutlinedIcon from "@mui/icons-material/AutoAwesomeOutlined";
import TrendingUpOutlinedIcon from "@mui/icons-material/TrendingUpOutlined";
import PieChartOutlineOutlinedIcon from "@mui/icons-material/PieChartOutlineOutlined";
import AccountBalanceWalletOutlinedIcon from "@mui/icons-material/AccountBalanceWalletOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import CircularProgress from "@mui/material/CircularProgress";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLanguage } from "@/i18n/LanguageContext";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  sourceLabel?: string;
  citedTransactionIds?: string[];
}

interface Conversation {
  id: number;
  title: string | null;
  created_at?: string;
  updated_at: string;
}

type StructuredVisual =
  | { type: "chart"; title: string; data: Array<{ label: string; value: number }> }
  | {
      type: "cards";
      title: string;
      items: Array<{ label: string; value: string | number; detail?: string }>;
    };

const STARTER_ICONS = [
  <TrendingUpOutlinedIcon key="0" sx={{ fontSize: 18, color: "#C9A24B" }} />,
  <PieChartOutlineOutlinedIcon key="1" sx={{ fontSize: 18, color: "#C9A24B" }} />,
  <AccountBalanceWalletOutlinedIcon key="2" sx={{ fontSize: 18, color: "#C9A24B" }} />,
  <ReceiptLongOutlinedIcon key="3" sx={{ fontSize: 18, color: "#C9A24B" }} />,
];

function parseStructuredVisual(content: string): StructuredVisual | null {
  const block = content.match(/```json\s*([\s\S]*?)```/i)?.[1];
  if (!block) return null;

  try {
    const value: unknown = JSON.parse(block);
    if (!value || typeof value !== "object") return null;
    const visual = value as Record<string, unknown>;
    if (typeof visual.title !== "string" || !visual.title.trim()) return null;

    if (
      visual.type === "chart" &&
      Array.isArray(visual.data) &&
      visual.data.length > 0 &&
      visual.data.every(
        (item) =>
          item &&
          typeof item === "object" &&
          typeof item.label === "string" &&
          typeof item.value === "number" &&
          Number.isFinite(item.value)
      )
    ) {
      return {
        type: "chart",
        title: visual.title,
        data: visual.data as Array<{ label: string; value: number }>,
      };
    }

    if (
      visual.type === "cards" &&
      Array.isArray(visual.items) &&
      visual.items.length > 0 &&
      visual.items.every(
        (item) =>
          item &&
          typeof item === "object" &&
          typeof item.label === "string" &&
          (typeof item.value === "string" || typeof item.value === "number") &&
          (item.detail === undefined || typeof item.detail === "string")
      )
    ) {
      return {
        type: "cards",
        title: visual.title,
        items: visual.items as Array<{
          label: string;
          value: string | number;
          detail?: string;
        }>,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function renderInlineFormatting(text: string): React.ReactNode {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, index) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <Box
          key={index}
          component="strong"
          sx={{ fontWeight: 600, color: "var(--text-strong)" }}
        >
          {token.slice(2, -2)}
        </Box>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <Box
          key={index}
          component="code"
          sx={{
            px: 0.6,
            py: 0.15,
            borderRadius: "4px",
            backgroundColor: "var(--surface-2)",
            border: "1px solid var(--border)",
            color: "#C9A24B",
            fontSize: "0.88em",
            fontFamily: "monospace",
          }}
        >
          {token.slice(1, -1)}
        </Box>
      );
    }
    return <React.Fragment key={index}>{token}</React.Fragment>;
  });
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split("\n");
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        const trimmed = line.trim();

        if (!trimmed) {
          return <Box key={idx} sx={{ height: 4 }} />;
        }

        const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch) {
          return (
            <Typography
              key={idx}
              sx={{
                color: "var(--text-strong)",
                fontWeight: 600,
                fontSize: headingMatch[1].length === 1 ? 16 : 14.5,
                mt: idx > 0 ? 0.75 : 0,
                letterSpacing: "0.01em",
              }}
            >
              {renderInlineFormatting(headingMatch[2])}
            </Typography>
          );
        }

        const bulletMatch = trimmed.match(/^([*\-•])\s+(.+)$/);
        if (bulletMatch) {
          return (
            <Box
              key={idx}
              sx={{
                display: "flex",
                alignItems: "flex-start",
                gap: 1.25,
                pl: 0.5,
              }}
            >
              <Box
                component="span"
                sx={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  backgroundColor: "#C9A24B",
                  mt: "8px",
                  flexShrink: 0,
                }}
              />
              <Typography
                component="div"
                sx={{
                  color: "var(--text)",
                  fontSize: 14,
                  lineHeight: 1.6,
                  flex: 1,
                }}
              >
                {renderInlineFormatting(bulletMatch[2])}
              </Typography>
            </Box>
          );
        }

        const numberedMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
        if (numberedMatch) {
          return (
            <Box
              key={idx}
              sx={{
                display: "flex",
                alignItems: "flex-start",
                gap: 1.25,
                pl: 0.25,
              }}
            >
              <Box
                component="span"
                sx={{
                  minWidth: 20,
                  height: 20,
                  borderRadius: "5px",
                  backgroundColor: "rgba(201, 162, 75, 0.14)",
                  border: "1px solid rgba(201, 162, 75, 0.35)",
                  color: "#C9A24B",
                  fontSize: 11,
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  mt: "2px",
                  flexShrink: 0,
                }}
              >
                {numberedMatch[1]}
              </Box>
              <Typography
                component="div"
                sx={{
                  color: "var(--text)",
                  fontSize: 14,
                  lineHeight: 1.6,
                  flex: 1,
                }}
              >
                {renderInlineFormatting(numberedMatch[2])}
              </Typography>
            </Box>
          );
        }

        return (
          <Typography
            key={idx}
            component="div"
            sx={{
              color: "var(--text)",
              fontSize: 14,
              lineHeight: 1.6,
            }}
          >
            {renderInlineFormatting(trimmed)}
          </Typography>
        );
      })}
    </Box>
  );
}

function readCitationIds(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .filter((id): id is string | number => typeof id === "string" || typeof id === "number")
          .map(String)
          .filter((id) => /^\d+$/.test(id))
      )
    );
  } catch (error) {
    console.error("Could not read saved transaction citations:", error);
    return [];
  }
}

export default function AssistantPage() {
  const queryClient = useQueryClient();
  const { locale, t, translateCategory } = useLanguage();
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [sessions, setSessions] = useState<Conversation[]>([]);
  const [historyAnchor, setHistoryAnchor] = useState<HTMLElement | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [isCreatingSession, setIsCreatingSession] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const retryMessageRef = useRef<string | null>(null);
  const retryMessageSavedRef = useRef(false);
  const hasInitialized = useRef(false);

  const activeSession = sessions.find((s) => s.id === sessionId);
  const intlLocale = locale === "fr" ? "fr-FR" : "en-US";

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const createSession = useCallback(async () => {
    const response = await fetch("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "New conversation" }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error ?? "Could not start a new conversation.");
    }
    setSessionId(data.id);
    setMessages([]);
    setRetryMessage(null);
    retryMessageRef.current = null;
    retryMessageSavedRef.current = false;
    setSessions((current) => [data, ...current.filter((session) => session.id !== data.id)]);
    setSessionError("");
  }, []);

  const openConversation = async (id: number) => {
    setHistoryAnchor(null);
    setSessionError("");
    setRetryMessage(null);
    retryMessageRef.current = null;
    retryMessageSavedRef.current = false;
    try {
      const response = await fetch(`/api/sessions/${id}/messages`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail ?? data.error ?? "Could not load conversation.");
      setMessages(
        data.map(
          (message: {
            id: number;
            sender: "user" | "assistant";
            content: string;
            cited_transaction_ids?: string | null;
          }) => ({
            id: String(message.id),
            role: message.sender,
            content: message.content,
            citedTransactionIds: readCitationIds(message.cited_transaction_ids),
          })
        )
      );
      setSessionId(id);
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not load conversation.");
    }
  };

  const deleteConversationById = async (targetId: number, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    try {
      const response = await fetch(`/api/sessions/${targetId}`, { method: "DELETE" });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.detail ?? result.error ?? "Could not delete conversation.");
      }
      const remaining = sessions.filter((session) => session.id !== targetId);
      setSessions(remaining);
      if (targetId === sessionId) {
        await createSession();
      }
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Could not delete conversation.");
    }
  };

  const handleClearChat = async () => {
    if (!sessionId) return;
    await deleteConversationById(sessionId);
  };

  useEffect(() => {
    if (hasInitialized.current) return;
    hasInitialized.current = true;
    const initializeAssistant = async () => {
      setIsCreatingSession(true);
      try {
        const response = await fetch("/api/sessions?limit=25", { cache: "no-store" });
        const history = await response.json();
        if (!response.ok) throw new Error(history.error ?? "Could not load conversation history.");
        setSessions(history);
        const latest: Conversation | undefined = Array.isArray(history) ? history[0] : undefined;
        const isReusableEmptySession =
          latest &&
          (!latest.title || latest.title === "New conversation" || latest.title === "New Chat") &&
          latest.created_at &&
          latest.created_at === latest.updated_at;
        if (isReusableEmptySession) {
          setSessionId(latest.id);
          setMessages([]);
          setSessionError("");
        } else {
          await createSession();
        }
      } catch (error) {
        setSessionError(error instanceof Error ? error.message : "Could not initialize the assistant.");
      } finally {
        setIsCreatingSession(false);
      }
    };

    void initializeAssistant();
  }, [createSession]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const maxSize = 10 * 1024 * 1024;
      if (file.size > maxSize) {
        setUploadError(t.statements.errorSize);
        return;
      }
      setUploadError("");
      setUploadedFile(file);
    }
  };

  const handleUpload = async () => {
    if (!uploadedFile) return;

    setUploadError("");
    const formData = new FormData();
    formData.append("file", uploadedFile);

    try {
      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? t.statements.errorUpload);
      setUploadedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      void queryClient.invalidateQueries({ queryKey: ["statements"] });
      if (result.imported_transactions) {
        void queryClient.invalidateQueries({ queryKey: ["transactions"] });
        void queryClient.invalidateQueries({ queryKey: ["budgets"] });
      }

      const msgId = `upload-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: msgId,
          role: "assistant",
          content:
            locale === "fr"
              ? `**Fichier importé avec succès :** \`${result.filename}\` (${(
                  result.size_bytes / 1024
                ).toFixed(2)} KB).\n${
                  result.imported_transactions
                    ? `* **${result.imported_transactions} transactions** ont été importées automatiquement.\n* Vos budgets et analyses sont maintenant à jour.`
                    : "Vous pouvez maintenant me demander d'analyser ce relevé."
                }`
              : `**File uploaded successfully:** \`${result.filename}\` (${(
                  result.size_bytes / 1024
                ).toFixed(2)} KB).\n${
                  result.imported_transactions
                    ? `* **${result.imported_transactions} transactions** were automatically imported into your account.\n* Your budgets and spending analytics are now updated.`
                    : "You can now ask me to analyze or summarize this statement."
                }`,
          sourceLabel: result.filename,
        },
      ]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : t.statements.errorUpload);
    }
  };

  const triggerPrompt = (promptText: string) => {
    if (isLoading || isCreatingSession || !sessionId) return;
    retryMessageRef.current = promptText;
    retryMessageSavedRef.current = false;
    formRef.current?.requestSubmit();
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const isRetrying = retryMessageRef.current !== null;
    const userMessage = retryMessageRef.current ?? input.trim();
    if (!userMessage || isLoading || !sessionId) return;
    retryMessageRef.current = null;

    const controller = new AbortController();
    activeRequest.current = controller;
    const userMessageId = `user-${Date.now()}`;
    const lastMessage = messages[messages.length - 1];
    const alreadyInState =
      isRetrying && lastMessage?.role === "user" && lastMessage.content === userMessage;

    if (!alreadyInState) {
      setMessages((prev) => [
        ...prev,
        {
          id: userMessageId,
          role: "user",
          content: userMessage,
        },
      ]);
      retryMessageSavedRef.current = false;
    }
    setInput("");
    setIsLoading(true);
    setSessionError("");
    setRetryMessage(null);

    const requestMessages = (
      alreadyInState
        ? messages
        : [...messages, { id: userMessageId, role: "user" as const, content: userMessage }]
    ).map((m) => ({ role: m.role, content: m.content }));

    try {
      if (!retryMessageSavedRef.current) {
        const userSaveResponse = await fetch(`/api/sessions/${sessionId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sender: "user", content: userMessage }),
        });
        if (!userSaveResponse.ok) {
          const saveResult = await userSaveResponse.json();
          throw new Error(saveResult.detail ?? saveResult.error ?? "Could not save your message.");
        }
        retryMessageSavedRef.current = true;
      }

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          messages: requestMessages,
          locale,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        throw new Error(
          typeof errorBody?.error === "string"
            ? errorBody.error
            : "Failed to get response from AI"
        );
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let assistantMessage = "";
      const assistantMessageId = `assistant-${Date.now()}`;
      let hasCreatedMessage = false;

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          assistantMessage += decoder.decode(value, { stream: true });

          if (assistantMessage && !hasCreatedMessage) {
            setMessages((prev) => [
              ...prev,
              {
                id: assistantMessageId,
                role: "assistant",
                content: assistantMessage,
              },
            ]);
            hasCreatedMessage = true;
          } else if (assistantMessage) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId ? { ...m, content: assistantMessage } : m
              )
            );
          }
        }

        assistantMessage += decoder.decode();
        if (assistantMessage && !hasCreatedMessage) {
          setMessages((prev) => [
            ...prev,
            {
              id: assistantMessageId,
              role: "assistant",
              content: assistantMessage,
            },
          ]);
        } else if (assistantMessage) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMessageId ? { ...m, content: assistantMessage } : m
            )
          );
        }
      }

      if (!assistantMessage.trim()) {
        throw new Error(
          "Gemini returned an empty response. Check the configured model and API access, then retry."
        );
      }

      const validTransactionIds = new Set(
        (response.headers.get("x-finance-transaction-ids") ?? "")
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean)
      );
      const citedIds = new Set(
        Array.from(assistantMessage.matchAll(/\[ID:\s*([^\]]+)\]/g), (match) =>
          match[1].trim()
        ).filter((id) => validTransactionIds.has(id))
      );
      assistantMessage = assistantMessage.replace(
        /\s*\[ID:\s*([^\]]+)\]/g,
        (citation, id: string) => (validTransactionIds.has(id.trim()) ? citation : "")
      );
      setMessages((current) =>
        current.map((message) =>
          message.id === assistantMessageId
            ? { ...message, content: assistantMessage, citedTransactionIds: Array.from(citedIds) }
            : message
        )
      );

      retryMessageSavedRef.current = false;
      if (assistantMessage && sessionId) {
        try {
          const saveResponse = await fetch(`/api/sessions/${sessionId}/messages`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sender: "assistant",
              content: assistantMessage,
              cited_transaction_ids: JSON.stringify(Array.from(citedIds)),
            }),
          });
          if (!saveResponse.ok) {
            const saveResult = await saveResponse.json();
            throw new Error(
              saveResult.detail ?? saveResult.error ?? "Could not save the assistant response."
            );
          }
          const sessionsResponse = await fetch("/api/sessions?limit=25", { cache: "no-store" });
          if (sessionsResponse.ok) setSessions(await sessionsResponse.json());
        } catch (err) {
          console.error("Failed to persist assistant message:", err);
          setSessionError(
            err instanceof Error ? err.message : "Could not save the assistant response."
          );
        }
      }
    } catch (err) {
      const wasCancelled = err instanceof DOMException && err.name === "AbortError";
      const message = wasCancelled
        ? "Response stopped."
        : err instanceof Error
          ? err.message
          : "Sorry, I encountered an error processing your request.";
      setSessionError(`${message} You can retry your request.`);
      setRetryMessage(userMessage);
      retryMessageRef.current = userMessage;
    } finally {
      activeRequest.current = null;
      setIsLoading(false);
    }
  };

  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: 980,
        height: { xs: "calc(100dvh - 57px)", md: "100dvh" },
        minHeight: 480,
        mx: "auto",
        px: { xs: 2, sm: 3.5, md: 5 },
        display: "flex",
        flexDirection: "column",
        pt: { xs: 2, md: 3.5 },
        pb: { xs: 2.5, md: 4 },
        color: "var(--text)",
      }}
    >
      {/* Top Header Bar */}
      <Box
        sx={{
          mb: 2,
          pb: 2,
          borderBottom: "1px solid var(--border)",
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          flexWrap: "wrap",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
          <Box
            sx={{
              width: 38,
              height: 38,
              borderRadius: "10px",
              background:
                "linear-gradient(135deg, rgba(201,162,75,0.22) 0%, rgba(201,162,75,0.06) 100%)",
              border: "1px solid rgba(201, 162, 75, 0.45)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#C9A24B",
              flexShrink: 0,
            }}
          >
            <AutoAwesomeOutlinedIcon sx={{ fontSize: 20 }} />
          </Box>
          <Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
              <Typography
                component="h1"
                sx={{
                  color: "var(--text)",
                  fontFamily: "Georgia, 'Times New Roman', serif",
                  fontSize: { xs: 22, sm: 24 },
                  fontWeight: 400,
                  lineHeight: 1.2,
                }}
              >
                {t.assistant.title}
              </Typography>
              <Box
                sx={{
                  px: 1,
                  py: 0.25,
                  borderRadius: "99px",
                  backgroundColor: "rgba(201, 162, 75, 0.12)",
                  border: "1px solid rgba(201, 162, 75, 0.3)",
                  color: "#C9A24B",
                  fontSize: 11,
                  fontWeight: 500,
                }}
              >
                {t.assistant.badge}
              </Box>
            </Box>
            <Typography sx={{ mt: 0.3, fontSize: 13, color: "var(--text-mute)" }}>
              {activeSession?.title && activeSession.title !== "New conversation"
                ? activeSession.title
                : t.assistant.defaultSubtitle}
            </Typography>
          </Box>
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Tooltip title={t.assistant.historyTooltip}>
            <Button
              aria-label="Conversation history"
              size="small"
              startIcon={<HistoryIcon fontSize="small" />}
              onClick={(event) => setHistoryAnchor(event.currentTarget)}
              sx={{
                color: "var(--text-mute)",
                backgroundColor: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: "8px",
                textTransform: "none",
                fontSize: 12.5,
                px: 1.25,
                py: 0.6,
                "&:hover": {
                  color: "#C9A24B",
                  borderColor: "#8A7239",
                  backgroundColor: "var(--surface-hover)",
                },
              }}
            >
              {t.assistant.historyButton(sessions.length)}
            </Button>
          </Tooltip>

          <Tooltip title={t.assistant.newChatTooltip}>
            <Box component="span">
              <Button
                aria-label="New conversation"
                size="small"
                startIcon={<AddIcon fontSize="small" />}
                disabled={isCreatingSession || isLoading}
                onClick={() =>
                  void createSession().catch((error: unknown) => {
                    setSessionError(
                      error instanceof Error
                        ? error.message
                        : "Could not start a new conversation."
                    );
                  })
                }
                sx={{
                  color: "var(--text-mute)",
                  backgroundColor: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: "8px",
                  textTransform: "none",
                  fontSize: 12.5,
                  px: 1.25,
                  py: 0.6,
                  "&:hover": {
                    color: "#C9A24B",
                    borderColor: "#8A7239",
                    backgroundColor: "var(--surface-hover)",
                  },
                }}
              >
                {t.assistant.newChatButton}
              </Button>
            </Box>
          </Tooltip>

          {messages.length > 0 && (
            <Tooltip title={t.assistant.deleteChatTooltip}>
              <Box component="span">
                <IconButton
                  type="button"
                  onClick={() => void handleClearChat()}
                  disabled={isLoading}
                  aria-label="Delete conversation"
                  sx={{
                    color: "var(--text-mute)",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--surface)",
                    borderRadius: "8px",
                    width: 34,
                    height: 34,
                    "&:hover": {
                      color: "#E2664B",
                      borderColor: "rgba(226, 102, 75, 0.45)",
                      backgroundColor: "rgba(226, 102, 75, 0.08)",
                    },
                  }}
                >
                  <RestartAltIcon fontSize="small" />
                </IconButton>
              </Box>
            </Tooltip>
          )}
        </Box>
      </Box>

      {/* Conversation History Menu */}
      <Menu
        anchorEl={historyAnchor}
        open={Boolean(historyAnchor)}
        onClose={() => setHistoryAnchor(null)}
        slotProps={{
          paper: {
            sx: {
              mt: 1,
              minWidth: 300,
              maxWidth: 380,
              maxHeight: 400,
              backgroundColor: "var(--surface)",
              color: "var(--text)",
              border: "1px solid var(--border)",
              borderRadius: "10px",
              boxShadow: "0 16px 40px rgba(0, 0, 0, 0.3)",
            },
          },
        }}
      >
        <Box sx={{ px: 2, py: 1, borderBottom: "1px solid var(--border)" }}>
          <Typography
            sx={{ fontSize: 11, fontWeight: 600, color: "var(--text-mute)", letterSpacing: "0.08em" }}
          >
            {t.assistant.recentConversations}
          </Typography>
        </Box>
        {sessions.length ? (
          sessions.map((session) => (
            <MenuItem
              key={session.id}
              selected={session.id === sessionId}
              onClick={() => void openConversation(session.id)}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1,
                py: 1.1,
                px: 2,
                whiteSpace: "normal",
                fontSize: 13,
                borderBottom: "1px solid var(--border-subtle)",
                "&.Mui-selected": {
                  backgroundColor: "var(--surface-2)",
                  borderLeft: "3px solid #C9A24B",
                },
                "&:hover": { backgroundColor: "var(--surface-hover)" },
              }}
            >
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography
                  sx={{
                    fontSize: 13,
                    fontWeight: session.id === sessionId ? 600 : 400,
                    color: session.id === sessionId ? "var(--text-strong)" : "var(--text)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {session.title && session.title !== "New conversation"
                    ? session.title
                    : t.assistant.newConversationTitle}
                </Typography>
                <Typography sx={{ mt: 0.25, color: "var(--text-faint)", fontSize: 11 }}>
                  {new Date(session.updated_at).toLocaleString(intlLocale, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </Typography>
              </Box>
              <IconButton
                size="small"
                aria-label={`Delete conversation ${session.title || session.id}`}
                onClick={(e) => void deleteConversationById(session.id, e)}
                sx={{
                  color: "var(--text-faint)",
                  p: 0.5,
                  "&:hover": { color: "#E2664B", backgroundColor: "rgba(226,102,75,0.12)" },
                }}
              >
                <ClearIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </MenuItem>
          ))
        ) : (
          <MenuItem disabled sx={{ fontSize: 13, py: 2 }}>
            {t.assistant.noConversations}
          </MenuItem>
        )}
      </Menu>

      {/* Error Banner */}
      {sessionError && (
        <Box
          role="alert"
          sx={{
            mb: 1.5,
            px: 2,
            py: 1,
            borderRadius: "8px",
            backgroundColor: "rgba(226, 102, 75, 0.1)",
            border: "1px solid rgba(226, 102, 75, 0.35)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1.5,
          }}
        >
          <Typography sx={{ color: "#E2664B", fontSize: 13 }}>{sessionError}</Typography>
          {retryMessage && (
            <Button
              size="small"
              variant="outlined"
              onClick={() => formRef.current?.requestSubmit()}
              sx={{
                color: "#C9A24B",
                borderColor: "#8A7239",
                textTransform: "none",
                fontSize: 12,
                flexShrink: 0,
                "&:hover": { borderColor: "#C9A24B", backgroundColor: "rgba(201,162,75,0.1)" },
              }}
            >
              {t.common.retry}
            </Button>
          )}
        </Box>
      )}

      {/* Main Message Scroll Area */}
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 2.25,
          pr: 0.5,
          pb: 2,
        }}
      >
        {messages.length === 0 && !isCreatingSession && (
          <Box
            sx={{
              my: "auto",
              py: 2,
              display: "flex",
              flexDirection: "column",
              gap: 3,
            }}
          >
            <Box
              sx={{
                p: { xs: 2.25, sm: 3.5 },
                borderRadius: "14px",
                backgroundColor: "var(--surface)",
                border: "1px solid var(--border)",
                display: "flex",
                flexDirection: "column",
                gap: 2.5,
              }}
            >
              <Box>
                <Typography
                  sx={{
                    color: "var(--text)",
                    fontFamily: "Georgia, 'Times New Roman', serif",
                    fontSize: { xs: 19, sm: 22 },
                    mb: 0.75,
                  }}
                >
                  {t.assistant.heroTitle}
                </Typography>
                <Typography sx={{ color: "var(--text-mute)", fontSize: 13.5, lineHeight: 1.55 }}>
                  {t.assistant.heroSubtitle}
                </Typography>
              </Box>

              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)" },
                  gap: 1.5,
                }}
              >
                {t.assistant.starters.map((item, idx) => (
                  <Box
                    key={item.prompt}
                    component="button"
                    type="button"
                    disabled={isLoading || isCreatingSession || !sessionId}
                    onClick={() => triggerPrompt(item.prompt)}
                    sx={{
                      p: 2,
                      textAlign: "left",
                      borderRadius: "10px",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--surface-2)",
                      color: "var(--text)",
                      cursor: isLoading || isCreatingSession || !sessionId ? "not-allowed" : "pointer",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 1.5,
                      transition: "all 160ms ease",
                      "&:hover:not(:disabled)": {
                        borderColor: "#8A7239",
                        backgroundColor: "var(--surface-hover)",
                        transform: "translateY(-1px)",
                      },
                    }}
                  >
                    <Box
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: "8px",
                        backgroundColor: "rgba(201, 162, 75, 0.1)",
                        border: "1px solid rgba(201, 162, 75, 0.25)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        mt: 0.25,
                      }}
                    >
                      {STARTER_ICONS[idx]}
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)" }}>
                        {item.title}
                      </Typography>
                      <Typography sx={{ mt: 0.35, fontSize: 12, color: "var(--text-mute)", lineHeight: 1.4 }}>
                        {item.description}
                      </Typography>
                    </Box>
                  </Box>
                ))}
              </Box>
            </Box>
          </Box>
        )}

        {messages.map((message) => {
          const isUser = message.role === "user";
          return (
            <Box
              key={message.id}
              sx={{
                display: "flex",
                justifyContent: isUser ? "flex-end" : "flex-start",
                width: "100%",
              }}
            >
              <Box
                sx={{
                  width: "fit-content",
                  maxWidth: isUser ? { xs: "90%", sm: "70%" } : { xs: "96%", sm: "82%" },
                  px: 2.25,
                  py: isUser ? 1.5 : 1.75,
                  backgroundColor: isUser ? "var(--surface-2)" : "var(--surface)",
                  border: isUser
                    ? "1px solid var(--border)"
                    : "1px solid rgba(201, 162, 75, 0.38)",
                  borderRadius: isUser ? "14px 14px 4px 14px" : "14px 14px 14px 4px",
                  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.08)",
                }}
              >
                {!isUser && (
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 0.75,
                      mb: 1,
                      pb: 0.75,
                      borderBottom: "1px solid var(--border-subtle)",
                    }}
                  >
                    <AutoAwesomeOutlinedIcon sx={{ fontSize: 14, color: "#C9A24B" }} />
                    <Typography
                      sx={{
                        fontSize: 11,
                        fontWeight: 600,
                        letterSpacing: "0.05em",
                        color: "#C9A24B",
                        textTransform: "uppercase",
                      }}
                    >
                      {t.assistant.assistantLabel}
                    </Typography>
                  </Box>
                )}

                {(() => {
                  const visual = parseStructuredVisual(message.content);
                  const textWithoutCitations = message.content
                    .replace(/\s*\[ID:\s*[^\]]+\]/g, "")
                    .replace(/\s*\[Statement:\s*[^,\]]+,\s*Chunk\s*#\d+\]/gi, "")
                    .replace(/\s*\([\s,;]*\)/g, "");
                  const visibleText = (visual
                    ? textWithoutCitations.replace(/```json\s*[\s\S]*?```/i, "")
                    : textWithoutCitations
                  ).trim();
                  const chartMaximum =
                    visual?.type === "chart"
                      ? Math.max(...visual.data.map((entry) => Math.abs(entry.value)), 1)
                      : 1;

                  return (
                    <>
                      {visibleText && renderFormattedText(visibleText)}
                      {visual && (
                        <Box
                          component="section"
                          aria-label={visual.title}
                          sx={{
                            mt: visibleText ? 1.75 : 0,
                            minWidth: { xs: 230, sm: 340 },
                            p: 2,
                            border: "1px solid var(--border)",
                            borderRadius: "10px",
                            backgroundColor: "var(--surface-2)",
                          }}
                        >
                          <Typography
                            sx={{
                              mb: 1.5,
                              color: "var(--text-strong)",
                              fontSize: 13.5,
                              fontWeight: 600,
                              letterSpacing: "0.01em",
                            }}
                          >
                            {visual.title}
                          </Typography>
                          {visual.type === "chart" ? (
                            <Box sx={{ display: "grid", gap: 1.25 }}>
                              {visual.data.map((item, index) => {
                                const barWidth = Math.max(
                                  (Math.abs(item.value) / chartMaximum) * 100,
                                  3
                                );
                                return (
                                  <Box key={`${item.label}-${index}`}>
                                    <Box
                                      sx={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        gap: 1.5,
                                        mb: 0.6,
                                      }}
                                    >
                                      <Typography
                                        sx={{ color: "var(--text)", fontSize: 12, fontWeight: 500 }}
                                      >
                                        {translateCategory(item.label)}
                                      </Typography>
                                      <Typography
                                        sx={{ color: "var(--text-strong)", fontSize: 12, fontWeight: 600 }}
                                      >
                                        {item.value.toLocaleString(intlLocale)} FCFA
                                      </Typography>
                                    </Box>
                                    <Box
                                      sx={{
                                        height: 8,
                                        borderRadius: 99,
                                        backgroundColor: "var(--border)",
                                        overflow: "hidden",
                                      }}
                                    >
                                      <Box
                                        sx={{
                                          width: `${barWidth}%`,
                                          height: "100%",
                                          borderRadius: 99,
                                          background:
                                            "linear-gradient(90deg, #C9A24B 0%, #E4BD68 100%)",
                                        }}
                                      />
                                    </Box>
                                  </Box>
                                );
                              })}
                            </Box>
                          ) : (
                            <Box
                              sx={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
                                gap: 1.25,
                              }}
                            >
                              {visual.items.map((item, index) => (
                                <Box
                                  key={`${item.label}-${index}`}
                                  sx={{
                                    p: 1.5,
                                    borderRadius: "8px",
                                    backgroundColor: "var(--surface)",
                                    border: "1px solid var(--border)",
                                  }}
                                >
                                  <Typography sx={{ color: "var(--text-mute)", fontSize: 11 }}>
                                    {item.label}
                                  </Typography>
                                  <Typography
                                    sx={{ mt: 0.5, color: "var(--text-strong)", fontSize: 15, fontWeight: 600 }}
                                  >
                                    {item.value}
                                  </Typography>
                                  {item.detail && (
                                    <Typography sx={{ mt: 0.4, color: "var(--text-mute)", fontSize: 10.5 }}>
                                      {item.detail}
                                    </Typography>
                                  )}
                                </Box>
                              ))}
                            </Box>
                          )}
                        </Box>
                      )}
                    </>
                  );
                })()}

                {(() => {
                  const citedIds = new Set([
                    ...(message.citedTransactionIds ?? []),
                    ...Array.from(message.content.matchAll(/\[ID:\s*([^\]]+)\]/g), (match) =>
                      match[1].trim()
                    ),
                  ]);
                  const statementMatches = Array.from(
                    message.content.matchAll(/\[Statement:\s*([^,\]]+),\s*Chunk\s*#(\d+)\]/gi),
                    (match) => ({
                      key: `${match[1].trim()}#${match[2].trim()}`,
                      label: `${match[1].trim()} · Chunk #${match[2].trim()}`,
                    })
                  );
                  const citedStatements = Array.from(
                    new Map(statementMatches.map((entry) => [entry.key, entry])).values()
                  );
                  const sourceLabel =
                    message.sourceLabel ??
                    (citedIds.size > 0
                      ? `${citedIds.size} transaction${citedIds.size === 1 ? "" : "s"}`
                      : undefined);

                  return citedIds.size > 0 || citedStatements.length > 0 ? (
                    <Box
                      sx={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: 0.75,
                        mt: 1.5,
                        pt: 1,
                        borderTop: "1px solid var(--border-subtle)",
                      }}
                    >
                      <Typography sx={{ color: "var(--text-mute)", fontSize: 11, fontWeight: 500 }}>
                        {t.assistant.verifiedSources}
                      </Typography>
                      {Array.from(citedIds).map((id) => (
                        <Box
                          key={id}
                          component={Link}
                          href={`/transactions/${encodeURIComponent(id)}`}
                          sx={{
                            px: 1,
                            py: 0.4,
                            borderRadius: "6px",
                            backgroundColor: "rgba(201, 162, 75, 0.12)",
                            border: "1px solid rgba(201, 162, 75, 0.3)",
                            color: "#C9A24B",
                            fontSize: 11,
                            fontWeight: 500,
                            lineHeight: 1.25,
                            textDecoration: "none",
                            transition: "all 140ms ease",
                            "&:hover": {
                              backgroundColor: "rgba(201, 162, 75, 0.22)",
                              color: "#D5A947",
                            },
                          }}
                        >
                          {t.assistant.transactionChip(id)}
                        </Box>
                      ))}
                      {citedStatements.map((stmt) => (
                        <Box
                          key={stmt.key}
                          component={Link}
                          href="/statements"
                          sx={{
                            px: 1,
                            py: 0.4,
                            borderRadius: "6px",
                            backgroundColor: "rgba(111, 191, 139, 0.12)",
                            border: "1px solid rgba(111, 191, 139, 0.32)",
                            color: "#6FBF8B",
                            fontSize: 11,
                            fontWeight: 500,
                            lineHeight: 1.25,
                            textDecoration: "none",
                            transition: "all 140ms ease",
                            "&:hover": {
                              backgroundColor: "rgba(111, 191, 139, 0.22)",
                            },
                          }}
                        >
                          {stmt.label}
                        </Box>
                      ))}
                    </Box>
                  ) : sourceLabel ? (
                    <Box
                      sx={{
                        display: "inline-flex",
                        mt: 1.25,
                        px: 1,
                        py: 0.45,
                        borderRadius: "6px",
                        backgroundColor: "var(--surface-2)",
                        border: "1px solid var(--border)",
                        color: "#C9A24B",
                        fontSize: 11,
                        lineHeight: 1.25,
                      }}
                    >
                      {t.assistant.sourcePrefix} {sourceLabel}
                    </Box>
                  ) : null;
                })()}
              </Box>
            </Box>
          );
        })}

        {isLoading && (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1.5,
              px: 2,
              py: 1.25,
              width: "fit-content",
              borderRadius: "12px",
              backgroundColor: "var(--surface)",
              border: "1px solid rgba(201, 162, 75, 0.3)",
            }}
          >
            <CircularProgress size={16} sx={{ color: "#C9A24B" }} />
            <Typography sx={{ color: "var(--text-mute)", fontSize: 13 }}>
              {t.assistant.analyzing}
            </Typography>
            <Button
              size="small"
              onClick={() => activeRequest.current?.abort()}
              sx={{
                color: "#C9A24B",
                textTransform: "none",
                fontSize: 12,
                minWidth: 0,
                px: 1,
                "&:hover": { backgroundColor: "rgba(201,162,75,0.12)" },
              }}
            >
              {t.assistant.stop}
            </Button>
          </Box>
        )}

        <div ref={messagesEndRef} />
      </Box>

      {/* Quick Follow-Up Chips When Conversation Has Messages */}
      {messages.length > 0 && !isLoading && (
        <Box
          sx={{
            display: "flex",
            gap: 0.75,
            overflowX: "auto",
            pb: 1,
            flexShrink: 0,
            "&::-webkit-scrollbar": { height: 4 },
          }}
        >
          {t.assistant.starters.map((item) => (
            <Button
              key={item.prompt}
              type="button"
              size="small"
              disabled={isLoading || isCreatingSession || !sessionId}
              onClick={() => triggerPrompt(item.prompt)}
              sx={{
                px: 1.25,
                py: 0.4,
                borderRadius: "99px",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text-mute)",
                fontSize: 11.5,
                whiteSpace: "nowrap",
                textTransform: "none",
                flexShrink: 0,
                "&:hover": {
                  borderColor: "#8A7239",
                  backgroundColor: "var(--surface-hover)",
                  color: "#C9A24B",
                },
              }}
            >
              {item.prompt}
            </Button>
          ))}
        </Box>
      )}

      {/* Pending File Upload Preview Banner */}
      {uploadedFile && (
        <Box
          sx={{
            backgroundColor: "var(--surface)",
            border: "1px solid #8A7239",
            borderRadius: "10px",
            px: 2,
            py: 1.25,
            mb: 1.5,
            display: "flex",
            alignItems: "center",
            gap: 2,
          }}
        >
          <AttachFileIcon sx={{ color: "#C9A24B", fontSize: 20 }} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography
              sx={{
                color: "var(--text)",
                fontSize: 13,
                fontWeight: 500,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {uploadedFile.name}
            </Typography>
            <Typography sx={{ color: "var(--text-mute)", fontSize: 11.5 }}>
              {(uploadedFile.size / 1024).toFixed(2)} KB · {t.assistant.readyToImport}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", gap: 1 }}>
            <Button
              size="small"
              variant="contained"
              onClick={handleUpload}
              disabled={isLoading}
              sx={{
                backgroundColor: "#C9A24B",
                color: "#0F1319",
                fontSize: 12,
                fontWeight: 600,
                textTransform: "none",
                "&:hover": { backgroundColor: "#D5A947" },
              }}
            >
              {t.assistant.uploadStatement}
            </Button>
            <IconButton
              size="small"
              aria-label={t.assistant.removeFileAria}
              onClick={() => {
                setUploadedFile(null);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
            >
              <ClearIcon sx={{ fontSize: 18, color: "var(--text-mute)" }} />
            </IconButton>
          </Box>
        </Box>
      )}

      {uploadError && (
        <Typography role="alert" sx={{ color: "#E2664B", fontSize: 12, mb: 1 }}>
          {uploadError}
        </Typography>
      )}

      {/* Bottom Composer Form */}
      <Box
        ref={formRef}
        component="form"
        onSubmit={handleSubmit}
        sx={{
          display: "flex",
          flexDirection: "column",
          gap: 0.75,
          pt: 1.5,
          borderTop: "1px solid var(--border)",
          flexShrink: 0,
        }}
      >
        <Box sx={{ display: "flex", gap: 1.25, alignItems: "center" }}>
          <Tooltip title={t.assistant.attachTooltip}>
            <Box component="span">
              <IconButton
                component="label"
                size="small"
                disabled={isLoading}
                aria-label={t.assistant.attachAria}
                className="assistant-attach"
                sx={{
                  color: "var(--text-mute)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--surface)",
                  width: 40,
                  height: 40,
                  borderRadius: "10px",
                  flexShrink: 0,
                  "&:hover": {
                    color: "#C9A24B",
                    borderColor: "#8A7239",
                    backgroundColor: "var(--surface-hover)",
                  },
                }}
              >
                <AttachFileIcon fontSize="small" />
                <input
                  ref={fileInputRef}
                  type="file"
                  hidden
                  accept=".csv,.pdf,.txt"
                  onChange={handleFileSelect}
                />
              </IconButton>
            </Box>
          </Tooltip>

          <TextField
            className="assistant-chat-input"
            fullWidth
            multiline
            maxRows={4}
            placeholder={t.assistant.inputPlaceholder}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setRetryMessage(null);
              retryMessageRef.current = null;
              retryMessageSavedRef.current = false;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (input.trim() && !isLoading && !isCreatingSession && sessionId) {
                  formRef.current?.requestSubmit();
                }
              }
            }}
            disabled={isLoading || isCreatingSession || !sessionId}
            size="small"
            sx={{
              flex: 1,
              minWidth: 0,
              "& .MuiOutlinedInput-root": {
                color: "var(--text)",
                backgroundColor: "var(--surface)",
                borderRadius: "10px",
                fontSize: 13.5,
                minHeight: 40,
                "& fieldset": { borderColor: "var(--border)" },
                "&:hover fieldset": { borderColor: "#8A7239" },
                "&.Mui-focused fieldset": { borderColor: "#C9A24B" },
              },
              "& .MuiOutlinedInput-input::placeholder": {
                color: "var(--text-mute)",
                opacity: 1,
              },
            }}
          />

          <Button
            type="submit"
            variant="contained"
            endIcon={<SendRoundedIcon sx={{ fontSize: 15 }} />}
            disabled={!input.trim() || isLoading || isCreatingSession || !sessionId}
            sx={{
              minWidth: 84,
              height: 40,
              px: 2,
              borderRadius: "10px",
              backgroundColor: "#C9A24B",
              color: "#0F1319",
              fontSize: 13,
              fontWeight: 600,
              textTransform: "none",
              boxShadow: "none",
              "&:hover": { backgroundColor: "#D5A947", boxShadow: "none" },
              "&.Mui-disabled": {
                backgroundColor: "var(--surface-2)",
                color: "var(--text-faint)",
              },
            }}
          >
            {t.assistant.send}
          </Button>
        </Box>
      </Box>
    </Box>
  );
}
