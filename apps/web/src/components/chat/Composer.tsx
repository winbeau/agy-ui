import {
  AlertTriangleIcon,
  AppWindowIcon,
  ArrowRightIcon,
  AtSignIcon,
  ChevronsDownUpIcon,
  ClockIcon,
  FileIcon,
  FolderIcon,
  GitForkIcon,
  InfoIcon,
  LightbulbIcon,
  ListTodoIcon,
  type LucideIcon,
  MessageCirclePlusIcon,
  MessageSquareIcon,
  MessagesSquareIcon,
  NetworkIcon,
  PaperclipIcon,
  PlusIcon,
  PuzzleIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  SquareSlashIcon,
  TimerIcon,
  XIcon,
} from "lucide-react";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { client } from "~/api/client";
import { hostId } from "~/api/hosts";
import { useHostName } from "~/state/hosts";
import type { AgentInfo, ConfigOption, ContentBlock, MentionKind, MentionTarget, QueuedMessage, SlashCommand, ThreadUsage } from "~/api/types";
import { useT } from "~/i18n";
import { extractContextTerms } from "~/lib/audioRecorder";
import { basename, type ContextLevel, contextLevel, formatTokens } from "~/lib/format";
import { getDesktopChrome, listenFileDrops, pickSystemFiles } from "~/lib/desktopChrome";
import { sendsMessage } from "~/lib/keyboard";
import { expandQuotes, insertQuote, quoteRanges, repairQuoteEdit } from "~/lib/quote";
import { cn } from "~/lib/utils";
import { usePrefs } from "~/state/prefs";
import type { DraftAttachment } from "~/state/draftStorage";
import { actions, emptyDraft, isSending, nextAttachmentId, shownOutgoing, useStore } from "~/state/store";
import { addAttachment, AttachmentError, IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_MESSAGE_IMAGE_BYTES, removeAttachment } from "~/api/attachments";
import { toast } from "~/state/toast";
import { FolderBrowser } from "../FolderBrowser";
import { useNow } from "../hooks";
import { Menu, MenuGroupLabel, MenuItem, MenuItemHint, MenuPopup, MenuTrigger, Popover, PopoverPopup, PopoverTrigger, Tip } from "../ui/overlay";
import { Ring, Spinner } from "../ui/primitives";
import { OptionPicker, composerControlClass } from "./OptionPicker";
import { isDangerChoice, optionText } from "./optionChoices";
import { RateLimitBadge, type UsageTone, rateLimitSource } from "./RateLimits";
import { type TranscriptSpan, VoiceButton } from "./VoiceButton";
import { type LocalCommand, localCommandOf, offeredCommands } from "./localCommands";
import { type ConversationHit, folderHits, transcriptPath, useConversationHits } from "./mentionSources";
import { ComposerInput } from "./ComposerInput";
import { useModelEfforts } from "./modelEfforts";
import { ModelPicker } from "./ModelPicker";
import { threadLeavingCommand, unlistedCommand } from "./slashCommand";

/** `@` offers files and the agent's own mention targets, such as Codex skills. */
type Trigger = { kind: "mention" | "command"; query: string; start: number; end: number };

function findTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret);
  const command = /^\/(\S*)$/.exec(before);
  if (command) return { kind: "command", query: command[1]!, start: 0, end: caret };
  const mention = /(^|\s)@([^\s@]*)$/.exec(before);
  if (mention) return { kind: "mention", query: mention[2]!, start: caret - mention[2]!.length - 1, end: caret };
  return null;
}

/** Whether a path still matches the query, so results of an earlier query never offer a wrong row. */
function stillMatches(path: string, query: string) {
  const lower = path.toLowerCase().replaceAll("\\", "/");
  let position = 0;
  for (const char of query.toLowerCase().replaceAll("\\", "/")) {
    position = lower.indexOf(char, position);
    if (position < 0) return false;
    position += char.length;
  }
  return true;
}

type Suggestion = {
  key: string;
  kind: "command" | "file" | "folder" | "conversation" | MentionKind;
  label: string;
  detail: string;
  insert: string;
  path?: string;
  conversation?: ConversationHit;
};

const targetCache = new Map<string, { at: number; targets: Promise<MentionTarget[]> }>();

function mentionTargets(agentId: string, cwd: string): Promise<MentionTarget[]> {
  const key = `${agentId}\n${cwd}`;
  for (const [entry, value] of targetCache) if (Date.now() - value.at >= 30_000) targetCache.delete(entry);
  const cached = targetCache.get(key);
  if (cached) return cached.targets;
  const targets: Promise<MentionTarget[]> = client()
    .request("agents.mentions", { agentId, cwd })
    .then((result) => result.targets)
    .catch(() => {
      if (targetCache.get(key)?.targets === targets) targetCache.delete(key);
      return [];
    });
  targetCache.set(key, { at: Date.now(), targets });
  return targets;
}

function rankTargets(targets: MentionTarget[], query: string, limit: number) {
  return targets
    .map((target) => {
      const name = target.name.toLowerCase();
      const at = name.indexOf(query);
      return { target, rank: at < 0 ? -1 : at === 0 || name.includes(`:${query}`) ? 0 : 1 + at };
    })
    .filter((hit) => hit.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.target.name.localeCompare(b.target.name))
    .slice(0, limit)
    .map((hit) => hit.target);
}

const IMAGE_NAME = /\.(png|jpe?g|gif|webp)$/i;

function isImageFile(file: File) {
  return file.type.startsWith("image/") || (file.type === "" && IMAGE_NAME.test(file.name));
}

function dangerActive(option: ConfigOption) {
  return option.choices.some((choice) => choice.value === option.currentValue && isDangerChoice(option, choice));
}

/** Sorts an agent's options into the composer's fixed places: the model with its effort on the left,
 * the permission mode on the right, the rest in the overflow menu. An option that currently skips
 * safeguards always stays in sight. */
export function composerSlots(options: ConfigOption[]) {
  const selectable = options.filter((option) => option.choices.length > 0);
  const model = selectable.find((option) => option.category === "model");
  const effort = selectable.find((option) => option.category === "thought_level");
  const modes = selectable.filter((option) => option.category === "mode");
  const primary = modes.find((option) => /permission|sandbox/i.test(option.id)) ?? modes[0];
  const shown = selectable.filter((option) => option === primary || (option !== model && option !== effort && dangerActive(option)));
  const placed = new Set([model, model ? effort : undefined, ...shown]);
  const rest = selectable.filter((option) => !placed.has(option));
  return { model, effort: model ? effort : undefined, modes: shown, extra: [...rest.filter((option) => option.category === "mode"), ...rest.filter((option) => option.category !== "mode")] };
}

const COMMAND_ICONS: Record<string, LucideIcon> = {
  btw: MessageCirclePlusIcon,
  compact: ChevronsDownUpIcon,
  fork: GitForkIcon,
  goal: TimerIcon,
  "grill-me": MessagesSquareIcon,
  learn: LightbulbIcon,
  plan: ListTodoIcon,
  schedule: ClockIcon,
  swarm: NetworkIcon,
  teamwork: NetworkIcon,
};

const SUGGESTION_ICONS: Record<Exclude<Suggestion["kind"], "command">, LucideIcon> = {
  app: AppWindowIcon,
  conversation: MessageSquareIcon,
  file: FileIcon,
  folder: FolderIcon,
  plugin: PuzzleIcon,
  skill: SparklesIcon,
};

/** Mounted composers by draft key; the newest one for a key takes quotes. */
const quoteTakers = new Map<string, ((text: string) => void)[]>();

/** Puts a quote into a composer at its caret and focuses it, or at the end of the stored draft when
 * that composer is not on screen. */
export function insertComposerQuote(draftKey: string, selected: string) {
  const take = quoteTakers.get(draftKey)?.at(-1);
  if (take) {
    take(selected);
    return;
  }
  actions.updateDraft(draftKey, (current) => {
    const { text, quotes } = insertQuote(current, current.text.length, current.text.length, selected);
    return { ...current, text, quotes };
  });
}

const PENDING_FOCUS_TTL_MS = 5_000;
let pendingFocus: { key: string; expiresAt: number } | null = null;

/** Focuses the composer for `draftKey` once mounted, placing the caret at the end. */
export function focusComposer(draftKey: string) {
  pendingFocus = { key: draftKey, expiresAt: Date.now() + PENDING_FOCUS_TTL_MS };
  requestAnimationFrame(() => {
    if (!pendingFocus || pendingFocus.key !== draftKey || Date.now() > pendingFocus.expiresAt) return;
    const area = document.querySelector<HTMLTextAreaElement>(`textarea[data-composer="${CSS.escape(draftKey)}"]`);
    if (area && !area.disabled) {
      pendingFocus = null;
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    }
  });
}

/** Appends a `@path` file mention to a thread composer and focuses it. */
export function mentionComposerPath(draftKey: string, path: string) {
  actions.updateDraft(draftKey, (current) => {
    const separator = current.text === "" || /\s$/.test(current.text) ? "" : " ";
    return {
      ...current,
      text: `${current.text}${separator}@${path} `,
      mentioned: current.mentioned.includes(path) ? current.mentioned : [...current.mentioned, path],
    };
  });
  focusComposer(draftKey);
}

export interface ComposerProps {
  draftKey: string;
  agentName: string;
  cwd: string | null;
  options: ConfigOption[];
  /** Set when the options are not known to be the conversation's own, and says so. */
  optionsHint?: string;
  commands: SlashCommand[];
  /** `level` comes with a model whose effort was chosen in the same step. */
  onOptionChange: (optionId: string, value: string, level?: { optionId: string; value: string }) => void;
  /** Reads the models again. */
  onRefreshOptions?: () => void;
  onSubmit: (content: ContentBlock[]) => Promise<void>;
  /** Commands AgyUI carries out itself. They never become part of the conversation. */
  localCommands?: LocalCommand[];
  onStop?: () => void;
  queue?: QueuedMessage[];
  onCancelQueued?: (queueId: string) => void;
  running?: boolean;
  midTurnInput?: boolean;
  imageInput: boolean;
  readOnly?: boolean;
  sendBlocked?: string | null;
  placeholder: string;
  leading?: ReactNode;
  /** Controls inside the frame, over the message box. */
  above?: ReactNode;
  usage?: ThreadUsage | null;
  /** Supplies the stored rate-limit snapshot and routing provider when the thread has no live data. */
  agent?: AgentInfo | null;
  autoFocus?: boolean;
}

const NO_COMMANDS: LocalCommand[] = [];

export function Composer(props: ComposerProps) {
  const t = useT();
  const host = useHostName();
  const { text: draft, attachments, quotes, mentioned } = useStore((s) => s.drafts[props.draftKey] ?? emptyDraft);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const [files, setFiles] = useState<{ cwd: string; paths: string[] }>({ cwd: "", paths: [] });
  const fileRequest = useRef(0);
  const [targets, setTargets] = useState<{ key: string; list: MentionTarget[] }>({ key: "", list: [] });
  const sending = useStore((s) => isSending(s, props.draftKey));
  const cancellable = useStore((s) => s.connection === "open" && isSending(s, props.draftKey) && !!shownOutgoing(s, props.draftKey));
  const [dragging, setDragging] = useState(false);
  const [choosingFolder, setChoosingFolder] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const localCommands = props.localCommands ?? NO_COMMANDS;
  const commands = useMemo(() => offeredCommands(props.commands, localCommands), [props.commands, localCommands]);
  const caretRef = useRef<{ draftKey: string; start: number; end: number } | null>(null);

  const setDraft = (text: string) => actions.updateDraft(props.draftKey, (current) => ({ ...current, text }));
  /** Attaches the images that still fit in one message and returns the ones that do not. */
  const appendAttachments = <T extends Omit<DraftAttachment, "id">>(images: T[]) => {
    let total = (useStore.getState().drafts[props.draftKey]?.attachments ?? []).reduce((sum, image) => sum + image.size, 0);
    const added: DraftAttachment[] = [];
    const rejected: T[] = [];
    for (const image of images) {
      if (image.size > MAX_IMAGE_BYTES || total + image.size > MAX_MESSAGE_IMAGE_BYTES) {
        rejected.push(image);
        continue;
      }
      total += image.size;
      added.push({ ...image, id: nextAttachmentId() });
    }
    if (added.length) {
      actions.updateDraft(props.draftKey, (current) => ({ ...current, attachments: [...current.attachments, ...added] }));
      actions.uploadAttachments(added);
    }
    return rejected;
  };

  const connection = useStore((s) => s.connection);
  useEffect(() => {
    for (const attachment of attachments) void actions.loadAttachment(attachment);
  }, [attachments, connection]);

  useEffect(() => {
    caretRef.current = null;
  }, [props.draftKey]);

  /** The live selection while the box has focus, else the one it had last, else the end. */
  const caretIn = (current: string) => {
    const area = textareaRef.current;
    if (area && document.activeElement === area) return { start: area.selectionStart, end: area.selectionEnd };
    const remembered = caretRef.current?.draftKey === props.draftKey ? caretRef.current : null;
    const start = Math.min(current.length, remembered?.start ?? current.length);
    return { start, end: Math.min(current.length, Math.max(start, remembered?.end ?? start)) };
  };

  const quoteAtCaret = (selected: string) => {
    const current = useStore.getState().drafts[props.draftKey] ?? emptyDraft;
    const { start, end } = caretIn(current.text);
    const { text, quotes: kept, caret } = insertQuote(current, start, end, selected);
    actions.updateDraft(props.draftKey, (draft) => ({ ...draft, text, quotes: kept }));
    caretRef.current = { draftKey: props.draftKey, start: caret, end: caret };
    const area = textareaRef.current;
    if (!area || area.disabled) return;
    area.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (document.activeElement === area) area.setSelectionRange(caret, caret);
    });
  };
  const quoteRef = useRef(quoteAtCaret);
  quoteRef.current = quoteAtCaret;

  useEffect(() => {
    const key = props.draftKey;
    const take = (text: string) => quoteRef.current(text);
    quoteTakers.set(key, [...(quoteTakers.get(key) ?? []), take]);
    return () => {
      const rest = (quoteTakers.get(key) ?? []).filter((entry) => entry !== take);
      if (rest.length) quoteTakers.set(key, rest);
      else quoteTakers.delete(key);
    };
  }, [props.draftKey]);

  const voiceContextTerms = useMemo(
    () => extractContextTerms(props.cwd, props.agentName),
    [props.cwd, props.agentName],
  );

  const insertTranscript = (spoken: string, previous?: TranscriptSpan): TranscriptSpan | null => {
    const current = useStore.getState().drafts[props.draftKey]?.text ?? "";
    if (previous) {
      if (current.slice(previous.start, previous.start + previous.text.length) !== previous.text) {
        return null;
      }
      const next = current.slice(0, previous.start) + spoken + current.slice(previous.start + previous.text.length);
      setDraft(next);
      const caret = previous.start + spoken.length;
      caretRef.current = { draftKey: props.draftKey, start: caret, end: caret };
      requestAnimationFrame(() => {
        if (textareaRef.current && document.activeElement === textareaRef.current) {
          textareaRef.current.setSelectionRange(caret, caret);
        }
      });
      return { start: previous.start, text: spoken };
    }
    const { start, end } = caretIn(current);
    const before = current.slice(0, start);
    const after = current.slice(end);
    const needLeadSpace = before.length > 0 && /[A-Za-z0-9.,!?;:]$/.test(before) && /^[A-Za-z0-9]/.test(spoken);
    const needTrailSpace = after.length > 0 && /[A-Za-z0-9]$/.test(spoken) && /^[A-Za-z0-9]/.test(after);
    const inserted = `${needLeadSpace ? " " : ""}${spoken}${needTrailSpace ? " " : ""}`;
    const next = before + inserted + after;
    setDraft(next);
    const caret = start + inserted.length;
    caretRef.current = { draftKey: props.draftKey, start: caret, end: caret };
    requestAnimationFrame(() => {
      if (textareaRef.current && document.activeElement === textareaRef.current) {
        textareaRef.current.setSelectionRange(caret, caret);
      }
    });
    return { start: start + (needLeadSpace ? 1 : 0), text: spoken };
  };

  useEffect(() => {
    if (pendingFocus?.key === props.draftKey && !props.readOnly) {
      if (Date.now() > pendingFocus.expiresAt) {
        pendingFocus = null;
      } else {
        const key = props.draftKey;
        const frame = requestAnimationFrame(() => {
          if (!pendingFocus || pendingFocus.key !== key || Date.now() > pendingFocus.expiresAt) return;
          const area = textareaRef.current;
          if (area && !area.disabled) {
            pendingFocus = null;
            area.focus();
            area.setSelectionRange(area.value.length, area.value.length);
          }
        });
        return () => cancelAnimationFrame(frame);
      }
    }
    const idle = !document.activeElement || document.activeElement === document.body;
    if (props.autoFocus && idle && matchMedia("(pointer: fine)").matches) textareaRef.current?.focus();
  }, [props.autoFocus, props.draftKey, props.readOnly]);

  useEffect(() => {
    if (trigger?.kind !== "mention" || !props.cwd) return;
    const cwd = props.cwd;
    const handle = setTimeout(() => {
      const request = ++fileRequest.current;
      client()
        .request("fs.find", { cwd, query: trigger.query, limit: 30 })
        .then((result) => result.paths)
        .catch((): string[] => [])
        .then((paths) => {
          if (fileRequest.current === request) setFiles({ cwd, paths });
        });
    }, 80);
    return () => clearTimeout(handle);
  }, [trigger?.kind, trigger?.query, props.cwd]);

  const agentId = props.agent?.id ?? null;
  const canTarget = !!agentId && !!props.agent?.capabilities.mentionTargets && !!props.cwd && !props.readOnly;
  const targetKey = canTarget ? `${agentId}\n${props.cwd}` : "";
  const targetsOpen = canTarget && trigger?.kind === "mention";
  useEffect(() => {
    if (!targetsOpen || !agentId || !props.cwd) return;
    let current = true;
    const key = `${agentId}\n${props.cwd}`;
    void mentionTargets(agentId, props.cwd).then((list) => {
      if (current) setTargets({ key, list });
    });
    return () => {
      current = false;
    };
  }, [targetsOpen, agentId, props.cwd]);

  const conversations = useConversationHits(trigger?.kind === "mention" ? trigger.query : null, props.draftKey, agentId);

  const suggestions = useMemo((): Suggestion[] => {
    if (!trigger) return [];
    if (trigger.kind === "command") {
      const query = trigger.query.toLowerCase();
      return commands
        .filter((command) => !command.leavesThread && command.name.toLowerCase().includes(query))
        .map((command) => ({
          key: `command:${command.name}`,
          kind: "command",
          label: command.name,
          detail: command.description ?? command.inputHint ?? "",
          insert: `/${command.name} `,
        }));
    }
    const query = trigger.query.toLowerCase();
    const available = targets.key === targetKey ? targets.list : [];
    const skills = rankTargets(available, query, query ? 30 : 6).map(
      (target): Suggestion => ({
        key: `${target.kind}:${target.insert}`,
        kind: target.kind,
        label: target.name,
        detail: target.description ?? "",
        insert: `${target.insert} `,
      }),
    );
    const mentionOrder: Record<MentionKind, number> = { skill: 0, plugin: 1, app: 2 };
    return [
      ...skills.sort((a, b) => mentionOrder[a.kind as MentionKind] - mentionOrder[b.kind as MentionKind]),
      ...(files.cwd === props.cwd ? folderHits(files.paths, query) : []).map(
        (path): Suggestion => ({ key: `folder:${path}`, kind: "folder", label: basename(path), detail: path, insert: `@${path}/ `, path: `${path}/` }),
      ),
      ...(files.cwd === props.cwd ? files.paths.filter((path) => stillMatches(path, trigger.query)) : []).map(
        (path): Suggestion => ({ key: `file:${path}`, kind: "file", label: basename(path), detail: path, insert: `@${path} `, path }),
      ),
      ...conversations.map((hit): Suggestion => ({ key: `conversation:${hit.id}`, kind: "conversation", label: hit.title, detail: hit.project, insert: "", conversation: hit })),
    ];
  }, [trigger, commands, files, props.cwd, targets, targetKey, conversations]);
  const highlight = Math.max(0, suggestions.findIndex((suggestion) => suggestion.key === highlightKey));

  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [highlight, suggestions]);

  const updateTrigger = (text: string, caret: number) => {
    const next = findTrigger(text, caret);
    setTrigger(next);
    if (next?.kind !== trigger?.kind || next?.query !== trigger?.query) setHighlightKey(null);
  };

  /** A conversation is mentioned through the transcript its agent keeps, which the agent can read. */
  const acceptConversation = async (hit: ConversationHit, { start, end }: Trigger) => {
    const path = await transcriptPath(hit);
    if (!path) {
      toast.info(t("composer.noTranscript"));
      return;
    }
    actions.updateDraft(props.draftKey, (current) => ({
      ...current,
      text: `${current.text.slice(0, start)}@${path} ${current.text.slice(end)}`,
      mentioned: [...new Set([...current.mentioned, path])],
    }));
    focusComposer(props.draftKey);
  };

  const accept = (index: number) => {
    const choice = suggestions[index];
    if (!trigger || !choice) return;
    if (choice.conversation) {
      void acceptConversation(choice.conversation, trigger);
      setTrigger(null);
      return;
    }
    const next = draft.slice(0, trigger.start) + choice.insert + draft.slice(trigger.end);
    const path = choice.path;
    actions.updateDraft(props.draftKey, (current) => ({
      ...current,
      text: next,
      mentioned: path && !current.mentioned.includes(path) ? [...current.mentioned, path] : current.mentioned,
    }));
    setTrigger(null);
    const caret = trigger.start + choice.insert.length;
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(caret, caret);
    });
  };

  const openTrigger = (next: string, caret: number) => {
    setDraft(next);
    setTrigger(findTrigger(next, caret));
    setHighlightKey(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(caret, caret);
    });
  };

  const startMention = () => {
    const area = textareaRef.current;
    const start = area ? area.selectionStart : draft.length;
    const end = area ? area.selectionEnd : draft.length;
    const before = draft.slice(0, start);
    const insert = before.length > 0 && !/\s$/.test(before) ? " @" : "@";
    openTrigger(before + insert + draft.slice(end), start + insert.length);
  };

  const startCommand = () => {
    const existing = /^\/\S*/.exec(draft)?.[0];
    if (existing) openTrigger(draft, existing.length);
    else openTrigger(`/${draft}`, 1);
  };

  const mentionPaths = (paths: string[]) => {
    if (paths.length === 0) return;
    actions.updateDraft(props.draftKey, (current) => {
      const separator = current.text === "" || /\s$/.test(current.text) ? "" : " ";
      return {
        ...current,
        text: `${current.text}${separator}${paths.map((path) => `@${path}`).join(" ")} `,
        mentioned: [...new Set([...current.mentioned, ...paths])],
      };
    });
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const addPaths = async (paths: string[]) => {
    const images = props.imageInput ? paths.filter((path) => IMAGE_NAME.test(path)) : [];
    let tooLarge = false;
    const handled = new Set<string>();
    const added = await Promise.all(
      images.map(async (path) => {
        try {
          const { id, mimeType, sizeBytes } = await addAttachment(path);
          handled.add(path);
          return [{ mimeType, size: sizeBytes, ref: id, url: "" }];
        } catch (error) {
          if (error instanceof AttachmentError && error.reason === "tooLarge") {
            handled.add(path);
            tooLarge = true;
          }
          return [];
        }
      }),
    );
    const rejected = appendAttachments(added.flat());
    for (const { ref } of rejected) void removeAttachment(ref).catch(() => undefined);
    if (tooLarge || rejected.length) toast.error(t("composer.imageTooLarge"));
    const rest = paths.filter((path) => !handled.has(path));
    if (hostId === null) mentionPaths(rest);
    else if (rest.some((path) => !images.includes(path))) toast.info(t("composer.filesOtherHost", { host: host ?? "" }));
    else if (rest.length > 0) toast.error(t("composer.imageUpload"));
  };

  const attach = () => {
    if (getDesktopChrome().chrome === "web") {
      fileInputRef.current?.click();
      return;
    }
    void pickSystemFiles().then((paths) => addPaths(paths));
  };

  const addPathsRef = useRef(addPaths);
  addPathsRef.current = addPaths;
  useEffect(() => {
    if (props.readOnly) return;
    return (
      listenFileDrops((event) => {
        if (event.kind === "drop") {
          setDragging(false);
          void addPathsRef.current(event.paths);
        } else {
          setDragging(event.kind === "over");
        }
      }) ?? undefined
    );
  }, [props.readOnly]);

  const addFiles = (list: FileList | File[]) => {
    const all = [...list];
    const images = all.filter(isImageFile);
    if (images.length < all.length) toast.info(host ? t("composer.filesOtherHost", { host }) : t("composer.filesNeedDesktop"));
    if (images.length === 0) return;
    if (!props.imageInput) {
      toast.info(t("composer.noImages", { agent: props.agentName }));
      return;
    }
    const supported = images.filter((file) => file.type === "" || IMAGE_TYPES.includes(file.type));
    if (supported.length < images.length) toast.error(t("composer.imageType"));
    const rejected = appendAttachments(supported.map((file) => ({
      mimeType: file.type,
      size: file.size,
      blob: file,
      url: URL.createObjectURL(file),
    })));
    for (const { url } of rejected) URL.revokeObjectURL(url);
    if (rejected.length) toast.error(t("composer.imageTooLarge"));
  };

  const hasContent = draft.trim().length > 0 || attachments.length > 0;
  const leavingCommand = props.readOnly ? null : threadLeavingCommand(draft, commands);
  const canSend = hasContent && !props.readOnly && !props.sendBlocked && !leavingCommand && !sending;
  const unconfirmed = useStore((s) => !!s.unconfirmedDrafts[props.draftKey]);
  const elsewhere = useStore((s) => !!s.openElsewhere[props.draftKey]);
  const draftNotice = useStore((s) => s.draftNotices[props.draftKey]);
  const unknownCommand = props.readOnly ? null : unlistedCommand(draft, commands, attachments.length);
  const completingCommand = trigger?.kind === "command" && suggestions.length > 0 &&
    !suggestions.some((item) => item.label.toLowerCase() === unknownCommand?.toLowerCase());

  const submit = () => {
    if (!canSend) return;
    const local = localCommandOf(expandQuotes(draft, quotes), props.commands, localCommands);
    if (local && attachments.length > 0) {
      toast.error(t("side.textOnly"));
      return;
    }
    if (caretRef.current?.draftKey === props.draftKey) caretRef.current = { draftKey: props.draftKey, start: 0, end: 0 };
    if (!local) {
      void actions.sendDraft(props.draftKey, props.onSubmit);
      return;
    }
    actions.updateDraft(props.draftKey, () => emptyDraft);
    local.command.run(local.text);
  };

  const efforts = useModelEfforts(agentId);
  const slots = useMemo(() => composerSlots(props.options), [props.options]);
  const stop = cancellable
    ? { label: t("composer.cancelSend"), run: () => void actions.cancelSend(props.draftKey) }
    : props.running && props.onStop
      ? { label: t("composer.stop"), run: props.onStop }
      : null;
  const context = contextLevel(props.usage?.lastTurn);
  const showContext = usePrefs((s) => s.composerShowContext);
  const showLimits = usePrefs((s) => s.composerShowLimits);
  const now = useNow(30_000);
  const limits = useMemo(() => rateLimitSource(props.agent, now), [props.agent, now]);
  const contextVisible = showContext && !!context;
  const limitsVisible = showLimits && limits.limits.length > 0;
  const canCommand = commands.length > 0 && !props.readOnly;

  const queuedPreview = (content: ContentBlock[]) => {
    const text = content
      .map((block) => (block.type === "text" ? block.text : block.type === "image" ? `[${t("item.image")}]` : `@${block.name ?? block.path}`))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    return text || "…";
  };

  return (
    <div className="mx-auto w-full max-w-(--chat-content-max-width)">
      {elsewhere && !props.readOnly ? (
        <HeldMessage
          text={t("elsewhere.notice")}
          disabled={sending}
          actions={[
            ...(props.agent?.capabilities.fork ? [{ label: t("elsewhere.copy"), run: () => void actions.continueInCopy(props.draftKey) }] : []),
            {
              label: t("elsewhere.sendAnyway"),
              run: () => {
                actions.settleOpenElsewhere(props.draftKey, true);
                submit();
              },
            },
          ]}
          onClose={() => actions.settleOpenElsewhere(props.draftKey, false)}
        />
      ) : unconfirmed && hasContent && !props.readOnly ? (
        <HeldMessage
          text={t("composer.deliveryUnknown")}
          disabled={sending || !!props.sendBlocked}
          actions={[
            {
              label: t("composer.resendAnyway"),
              run: () => {
                actions.confirmVerbatimResend(props.draftKey);
                submit();
              },
            },
          ]}
          onClose={() => actions.dismissUnconfirmedDraft(props.draftKey)}
        />
      ) : null}
      {leavingCommand || (unknownCommand && !completingCommand) ? (
        <div role="status" className="mb-1.5 flex items-center gap-2 rounded-lg border border-border/70 bg-card/75 px-2.5 py-1 text-xs text-muted-foreground">
          <InfoIcon className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {leavingCommand
              ? t("composer.leavesThread", { command: `/${leavingCommand}` })
              : t("composer.unlistedCommand", { command: `/${unknownCommand}`, agent: props.agentName })}
          </span>
        </div>
      ) : null}
      {draftNotice && !props.readOnly ? (
        <div role="status" className="mb-1.5 flex items-center gap-2 rounded-lg border border-border/70 bg-card/75 px-2.5 py-1 text-xs text-muted-foreground">
          <InfoIcon className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{t(draftNotice === "notKept" ? "composer.draftNotKept" : "composer.draftImagesLost")}</span>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => actions.dismissDraftNotice(props.draftKey)}
            className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <XIcon className="size-3" />
          </button>
        </div>
      ) : null}
      {props.queue && props.queue.length > 0 ? (
        <div className="mb-1.5 flex flex-col gap-1 px-1">
          {props.queue.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center gap-2 rounded-lg border border-border/70 bg-card/75 px-2.5 py-1 text-xs text-muted-foreground"
            >
              <span className="shrink-0 font-medium text-foreground/80">{t(props.running ? "composer.queued" : "composer.queueHeld")}</span>
              <span className="min-w-0 flex-1 truncate">{queuedPreview(entry.content)}</span>
              {props.onCancelQueued ? (
                <Tip label={t("composer.editQueued")}>
                  <button
                    type="button"
                    aria-label={t("composer.cancelQueued")}
                    onClick={() => props.onCancelQueued?.(entry.id)}
                    className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <XIcon className="size-3" />
                  </button>
                </Tip>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      <div
        className={cn(
          "@container relative rounded-3xl border border-border bg-muted p-[5px] transition-[border-color,background-color] duration-150 focus-within:border-input",
          dragging && "border-primary/60 bg-primary/8",
        )}
        onDragOver={(event) => {
          if ([...event.dataTransfer.items].some((item) => item.kind === "file")) {
            event.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void addFiles(event.dataTransfer.files);
        }}
      >
        {trigger && (suggestions.length > 0 || trigger.kind === "mention") ? (
          <div className="surface-popover absolute inset-x-[5px] bottom-full z-20 mb-1.5 overflow-hidden rounded-2xl shadow-[0_16px_40px_-18px_rgb(0_0_0/45%)]">
            <div ref={listRef} className="max-h-72 overflow-y-auto py-1.5" role="listbox" aria-label={trigger.kind === "command" ? t("composer.actions") : t("composer.mentions")}>
              {suggestions.length === 0 ? (
                <div className="px-3.5 py-1.5 text-sm text-muted-foreground">{t("composer.noFiles")}</div>
              ) : (
                suggestions.map((suggestion, index) => {
                  const Icon = suggestion.kind === "command" ? (COMMAND_ICONS[suggestion.label] ?? SquareSlashIcon) : SUGGESTION_ICONS[suggestion.kind];
                  return (
                    <Fragment key={suggestion.key}>
                      {suggestion.kind !== "command" && (index === 0 || suggestions[index - 1]!.kind !== suggestion.kind) ? (
                        <div role="presentation" className={cn("px-3.5 pb-1 text-xs font-medium text-muted-foreground", index === 0 ? "pt-0.5" : "pt-2")}>
                          {suggestion.kind === "folder" ? t("composer.folders") : suggestion.kind === "conversation" ? t("composer.conversations") : suggestion.kind === "skill" ? t("composer.skills") : suggestion.kind === "plugin" ? t("composer.plugins") : suggestion.kind === "app" ? t("composer.apps") : t("composer.files")}
                        </div>
                      ) : null}
                      <button
                        type="button"
                        role="option"
                        aria-selected={index === highlight}
                        title={suggestion.detail || undefined}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setHighlightKey(suggestion.key)}
                        onClick={() => accept(index)}
                        className={cn("flex h-7 w-full min-w-0 items-center gap-2.5 px-3.5 text-left text-sm", index === highlight && "bg-secondary")}
                      >
                        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className={cn("truncate", suggestion.kind === "conversation" ? "min-w-0" : "max-w-[60%] shrink-0")}>{suggestion.label}</span>
                        <span className="min-w-0 truncate text-muted-foreground">{suggestion.detail}</span>
                      </button>
                    </Fragment>
                  );
                })
              )}
            </div>
          </div>
        ) : null}
        {props.above ? <div className="flex min-w-0 flex-wrap items-center gap-1 px-1.5 pt-0.5 pb-1.5">{props.above}</div> : null}
        <div className="relative isolate w-full rounded-[19px] border border-card-border bg-card shadow-composer">
        {attachments.length > 0 ? (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {attachments.map((attachment) => (
              <div key={attachment.id} className="group/attachment relative">
                {attachment.url ? (
                  <button
                    type="button"
                    aria-label={t("image.expand")}
                    aria-busy={!attachment.ref}
                    onClick={() => actions.openLightbox({ src: attachment.url, alt: t("item.image") })}
                    className="block cursor-zoom-in rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <img src={attachment.url} alt="" className={cn("size-14 rounded-lg border object-cover", !attachment.ref && "opacity-60")} />
                  </button>
                ) : (
                  <div role="img" aria-label={t("item.image")} className="size-14 rounded-lg border bg-muted" />
                )}
                <button
                  type="button"
                  aria-label={t("composer.removeAttachment")}
                  onClick={() => actions.updateDraft(props.draftKey, (current) => ({
                    ...current,
                    attachments: current.attachments.filter((item) => item.id !== attachment.id),
                  }))}
                  className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border bg-popover text-muted-foreground shadow-sm hover:text-foreground"
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <ComposerInput
          areaRef={textareaRef}
          quotes={quotes}
          mentioned={mentioned}
          data-composer={props.draftKey}
          value={draft}
          disabled={props.readOnly}
          placeholder={props.placeholder}
          onChange={(event) => {
            const repaired = repairQuoteEdit(draft, event.target.value, quotes);
            if (repaired) {
              const { caret } = repaired;
              const area = event.target;
              caretRef.current = { draftKey: props.draftKey, start: caret, end: caret };
              setDraft(repaired.text);
              setTrigger(null);
              requestAnimationFrame(() => area.setSelectionRange(caret, caret));
              return;
            }
            caretRef.current = {
              draftKey: props.draftKey,
              start: event.target.selectionStart,
              end: event.target.selectionEnd,
            };
            setDraft(event.target.value);
            updateTrigger(event.target.value, event.target.selectionStart);
          }}
          onSelect={(event) => {
            const { selectionStart: at, selectionEnd, value } = event.currentTarget;
            const inside = at === selectionEnd ? quoteRanges(value, quotes).find(({ start, end }) => start < at && at < end) : undefined;
            if (inside) {
              const from = caretRef.current?.draftKey === props.draftKey ? caretRef.current.start : at;
              const edge = from <= inside.start ? inside.end : from >= inside.end ? inside.start : at - inside.start < inside.end - at ? inside.start : inside.end;
              event.currentTarget.setSelectionRange(edge, edge);
              return;
            }
            if (document.activeElement === event.currentTarget) {
              caretRef.current = {
                draftKey: props.draftKey,
                start: event.currentTarget.selectionStart,
                end: event.currentTarget.selectionEnd,
              };
            }
            updateTrigger(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onBlur={(event) => {
            caretRef.current = {
              draftKey: props.draftKey,
              start: event.currentTarget.selectionStart,
              end: event.currentTarget.selectionEnd,
            };
            setTimeout(() => setTrigger(null), 120);
          }}
          onPaste={(event) => {
            const data = event.clipboardData;
            const fromFiles = [...data.files].filter(isImageFile);
            const images =
              fromFiles.length > 0
                ? fromFiles
                : [...data.items]
                    .map((item) => (item.kind === "file" && item.type.startsWith("image/") ? item.getAsFile() : null))
                    .filter((file): file is File => file !== null);
            if (images.length > 0) {
              event.preventDefault();
              void addFiles(images);
            }
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter" && window.matchMedia("(pointer: coarse)").matches) return;
            if (trigger && suggestions.length > 0) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const delta = event.key === "ArrowDown" ? 1 : -1;
                setHighlightKey(suggestions[(highlight + delta + suggestions.length) % suggestions.length]!.key);
                return;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                accept(highlight);
                return;
              }
            }
            if (event.key === "Escape" && trigger) {
              event.preventDefault();
              setTrigger(null);
              return;
            }
            if (sendsMessage(event, usePrefs.getState().sendKey, draft)) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="flex items-center gap-1 px-1.5 pt-0.5 pb-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-0.5">
            <Menu>
              <Tip label={t("composer.add")}>
                <MenuTrigger disabled={props.readOnly} className={cn(composerControlClass, "px-1.5")} aria-label={t("composer.add")}>
                  <PlusIcon />
                </MenuTrigger>
              </Tip>
              <MenuPopup side="top" align="start" sideOffset={8} className="w-52 rounded-xl" finalFocus={textareaRef}>
                <MenuGroupLabel>{t("composer.addContext")}</MenuGroupLabel>
                <MenuItem disabled={props.readOnly} title={t("composer.attach")} onClick={attach}>
                  <PaperclipIcon />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{t("composer.files")}</span>
                    {!props.imageInput ? <MenuItemHint>{t("composer.noImages", { agent: props.agentName })}</MenuItemHint> : null}
                  </span>
                </MenuItem>
                <MenuItem disabled={props.readOnly} onClick={() => setChoosingFolder(true)}>
                  <FolderIcon />
                  {t("composer.folder")}
                </MenuItem>
                <MenuItem disabled={props.readOnly || !props.cwd} onClick={startMention}>
                  <AtSignIcon />
                  {t("composer.mentions")}
                </MenuItem>
                <MenuItem disabled={!canCommand} onClick={startCommand}>
                  <SquareSlashIcon />
                  {t("composer.actions")}
                </MenuItem>
              </MenuPopup>
            </Menu>
            {props.leading}
            {slots.model ? (
              <ModelPicker
                agentId={agentId}
                model={slots.model}
                effort={slots.effort}
                efforts={efforts}
                limits={limits}
                hint={props.optionsHint}
                disabled={props.readOnly}
                onChange={props.onOptionChange}
                onRefresh={props.onRefreshOptions}
              />
            ) : null}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept={IMAGE_TYPES.join(",")}
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files) void addFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <div className="flex min-w-0 shrink items-center gap-0.5">
            {slots.modes.map((option) => (
              <OptionPicker
                key={option.id}
                option={option}
                disabled={props.readOnly}
                onChange={(value) => props.onOptionChange(option.id, value)}
              />
            ))}
            {slots.extra.length > 0 ? (
              <Popover>
                <Tip label={t("composer.moreOptions")}>
                  <PopoverTrigger disabled={props.readOnly} className={cn(composerControlClass, "px-1.5")} aria-label={t("composer.moreOptions")}>
                    <SlidersHorizontalIcon />
                  </PopoverTrigger>
                </Tip>
                <PopoverPopup side="top" align="end" className="w-80 max-w-[calc(100vw-2rem)] p-1.5">
                  {slots.extra.map((option) => (
                    <div key={option.id} className="flex min-w-0 flex-wrap items-center gap-x-3 rounded-md ps-2">
                      <span className="min-w-0 text-sm text-muted-foreground" title={optionText(t, option.description ?? option.name)}>
                        {optionText(t, option.name)}
                      </span>
                      <div className="ms-auto flex min-w-0 max-w-full">
                        <OptionPicker
                          option={option}
                                    disabled={props.readOnly}
                          onChange={(value) => props.onOptionChange(option.id, value)}
                          fullWidth
                        />
                      </div>
                    </div>
                  ))}
                </PopoverPopup>
              </Popover>
            ) : null}
            {contextVisible ? <ContextMeter {...context} compacting={!!props.usage?.compactingSince} /> : null}
            {!props.readOnly && window.isSecureContext ? (
              <VoiceButton contextTerms={voiceContextTerms} onTranscript={insertTranscript} />
            ) : null}
            {stop ? (
              <Tip label={stop.label}>
                <button
                  type="button"
                  aria-label={stop.label}
                  onClick={stop.run}
                  className="ms-0.5 flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-error/12 text-error transition-colors hover:bg-error/20 sm:size-7"
                >
                  {stopIcon}
                </button>
              </Tip>
            ) : null}
            {!stop || hasContent ? (
              <Tip label={props.sendBlocked ?? (props.running ? (props.midTurnInput ? t("composer.steer") : t("composer.queue")) : t("composer.send"))}>
                <button
                  type="button"
                  aria-label={t("composer.send")}
                  disabled={!canSend}
                  onClick={() => submit()}
                  className="ms-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-message-action text-message-action-foreground transition-colors duration-150 enabled:cursor-pointer enabled:hover:bg-message-action-hover disabled:bg-secondary disabled:text-muted-foreground sm:size-7"
                >
                  {sending ? (
                    <Spinner className="size-3.5" />
                  ) : (
                    <ArrowRightIcon className="size-4" />
                  )}
                </button>
              </Tip>
            ) : null}
          </div>
        </div>
      </div>
      </div>
      {limitsVisible ? (
        <div className="flex justify-end px-2 pt-1.5 text-muted-foreground">
          <RateLimitBadge source={limits} />
        </div>
      ) : null}
      <FolderBrowser open={choosingFolder} onOpenChange={setChoosingFolder} onChoose={(path) => mentionPaths([`${path.replace(/[\\/]+$/, "")}/`])} />
    </div>
  );
}

const stopIcon = (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
    <rect x="2" y="2" width="8" height="8" rx="1.5" />
  </svg>
);

/** Why the draft is still here, and what can be done with it. */
function HeldMessage({ text, disabled, actions: choices, onClose }: { text: string; disabled: boolean; actions: { label: string; run: () => void }[]; onClose: () => void }) {
  const t = useT();
  return (
    <div role="alert" className="mb-1.5 flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning-surface/70 px-2.5 py-1.5 text-xs text-foreground">
      <AlertTriangleIcon className="size-3.5 shrink-0 text-warning-foreground" />
      <span className="min-w-0 flex-1 basis-56">{text}</span>
      {choices.map(({ label, run }) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          onClick={run}
          className="shrink-0 cursor-pointer rounded-md border border-border/80 bg-background/80 px-2 py-0.5 font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
        >
          {label}
        </button>
      ))}
      <button
        type="button"
        aria-label={t("common.close")}
        onClick={onClose}
        className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <XIcon className="size-3" />
      </button>
    </div>
  );
}

function ContextMeter({ percent, tokens, compacting }: ContextLevel & { compacting: boolean }) {
  const t = useT();
  const level = percent ?? 0;
  const tone: UsageTone = level >= 90 ? "error" : level >= 80 ? "warning" : null;
  const summary = percent === null ? t("composer.contextUnknown") : t("composer.contextUsed", { n: percent });
  const details = (
    <div className="flex flex-col gap-0.5">
      {compacting ? <span className="text-foreground">{t("compaction.running")}</span> : null}
      <span className="text-foreground">{summary}</span>
      {tokens ? (
        <span className="text-muted-foreground tabular-nums">
          {t("composer.contextTokens", { used: formatTokens(tokens.used), window: formatTokens(tokens.window) })}
        </span>
      ) : null}
    </div>
  );
  return (
    <Tip label={details}>
      <span role="img" tabIndex={0} aria-label={compacting ? `${t("compaction.running")} · ${summary}` : summary} data-compacting={compacting || undefined} className="inline-flex size-7 shrink-0 items-center justify-center rounded-full outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <Ring percent={level} tone={tone ?? "neutral"} className={cn(compacting && "motion-safe:animate-blink")} />
      </span>
    </Tip>
  );
}
