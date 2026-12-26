import { ChevronDownIcon, KeyRoundIcon, LaptopIcon, RefreshCwIcon, SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { client } from "~/api/client";
import type { AgentInfo, ConfigOption, ContentBlock, SlashCommand, WorktreeInfo } from "~/api/types";
import { useT } from "~/i18n";
import { basename, samePath, tildePath } from "~/lib/format";
import { PRIMARY_AGENT } from "~/lib/primaryAgent";
import { cn } from "~/lib/utils";
import { getPrefs, rememberAgentOption, resolveSavedAgentOptions, savePrefs, usePrefs } from "~/state/prefs";
import { actions, newDraftKey, useStore, shownOutgoing } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { HostTag } from "../HostSwitcher";
import { VerreMark } from "../VerreMark";
import { SignInMethods } from "../SignIn";
import { FolderBrowser } from "../FolderBrowser";
import { TitleBar } from "../TitleBar";
import { UpdateButton } from "../UpdateButton";
import { isQuickChatFolder, isScratchOrTempPath } from "~/lib/quickChats";
import { Menu, MenuGroupLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/overlay";
import { Spinner } from "../ui/primitives";
import { Composer } from "./Composer";
import { useKnownCommands } from "./knownCommands";
import type { LocalCommand } from "./localCommands";
import { OutgoingMessage } from "./OutgoingMessage";
import { ProjectPicker, projectActivityAt } from "./ProjectPicker";
import { composerControlClass } from "./OptionPicker";


export function NewThread({ projectPath }: { projectPath: string | null }) {
  const t = useT();
  const agents = useStore((s) => s.agents);
  const agentsLoading = useStore((s) => s.agentsLoading);
  const projects = useStore((s) => s.projects);
  const home = useStore((s) => s.app?.homeDir);
  const app = useStore((s) => s.app);
  const [baseOptions, setBaseOptions] = useState<ConfigOption[]>([]);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [defaults, setDefaults] = useState<Record<string, string>>({});
  const [needsSession, setNeedsSession] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [optionsReadyFor, setOptionsReadyFor] = useState<string | null>(null);
  const [defaultModelAcceptedFor, setDefaultModelAcceptedFor] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const bypassMemoryScope = usePrefs((s) => s.bypassMemoryScope);
  const activityDays = usePrefs((s) => s.sidebarActivityDays);
  const reqSeqRef = useRef(0);

  const selectCwd = (next: string | null) => {
    actions.retargetNewDraft(projectPath, next);
    actions.navigate({ view: "new", projectPath: next, agentId: null }, true);
  };
  const found = agents.find((entry) => entry.id === PRIMARY_AGENT);
  const agent = found?.installed && !found.error ? found : undefined;
  const missingAgent = !agentsLoading && !agent ? found : undefined;
  const canPrepare = agent && (agent.kind !== "acp" || agent.capabilities.sessionManagement.delete);
  const optionsRevision = useStore((s) => (agent ? (s.optionsRevision[agent.id] ?? 0) : 0));
  const visibleProjects = useMemo(() => {
    return projects
      .filter((p) => p.exists && !p.hidden && !isScratchOrTempPath(p.path) && !isQuickChatFolder(p.path, projects, app))
      .sort((a, b) => {
        const pinnedDiff = Number(b.pinned) - Number(a.pinned);
        if (pinnedDiff !== 0) return pinnedDiff;
        const activityDiff = (projectActivityAt(b) ?? 0) - (projectActivityAt(a) ?? 0);
        if (activityDiff !== 0) return activityDiff;
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.path.localeCompare(b.path);
      });
  }, [projects, app]);
  const selectedProject = useMemo(
    () => (projectPath ? projects.find((p) => samePath(p.path, projectPath)) : undefined),
    [projectPath, projects],
  );
  const effectiveCwd = selectedProject?.path ?? projectPath;
  const draftKey = newDraftKey(effectiveCwd);
  const missingFolder = !!selectedProject && !selectedProject.exists;
  const selectedName = effectiveCwd ? (selectedProject?.name ?? (basename(effectiveCwd) || tildePath(effectiveCwd, home))) : null;
  const duplicateProjectName = useMemo(
    () => !!selectedName && visibleProjects.filter((p) => p.name.toLowerCase() === selectedName.toLowerCase()).length > 1,
    [selectedName, visibleProjects],
  );
  const optionContext = JSON.stringify([agent?.id, agent?.version, effectiveCwd]);
  const realProjectCwd = effectiveCwd && !isScratchOrTempPath(effectiveCwd) && !isQuickChatFolder(effectiveCwd, projects, app) ? effectiveCwd : null;
  const worktreeCwd = effectiveCwd && !missingFolder && !isQuickChatFolder(effectiveCwd, projects, app) ? effectiveCwd : null;
  const worktreesResult = useStore((s) => {
    if (!worktreeCwd) return undefined;
    const direct = s.worktrees[worktreeCwd];
    if (direct) return direct;
    return Object.values(s.worktrees).find((result) => result.worktrees.some((wt) => samePath(wt.path, worktreeCwd)));
  });

  // Git keeps listing a worktree whose folder was deleted. Older hosts do not report `exists`.
  const worktrees = worktreesResult?.worktrees.filter((wt) => wt.exists !== false) ?? [];

  useEffect(() => {
    if (worktreeCwd) void actions.refreshWorktrees(worktreeCwd);
  }, [worktreeCwd]);

  const hydrateLoadedOptions = (
    targetAgentId: string,
    targetCwd: string | null,
    targetRealCwd: string | null,
    result: { options: ConfigOption[]; commands: SlashCommand[]; needsSession?: boolean },
    seq: number,
    prepareModel = false,
  ) => {
    setBaseOptions(result.options);
    const baseDefaults = Object.fromEntries(result.options.map((option) => [option.id, option.currentValue]));
    setDefaults(baseDefaults);
    setCommands(result.commands);
    setNeedsSession(!!result.needsSession);
    const saved = resolveSavedAgentOptions(targetAgentId, targetRealCwd, result.options, bypassMemoryScope);
    setOverrides(saved);

    const modelOption = result.options.find((option) => option.category === "model");
    const savedModel = modelOption ? saved[modelOption.id] : undefined;
    if (!modelOption || !savedModel || savedModel === modelOption.currentValue) return;

    const readModel = (prepare: boolean) =>
      client().request("agents.options", {
        agentId: targetAgentId,
        ...(targetCwd ? { cwd: targetCwd } : {}),
        selected: { [modelOption.id]: savedModel },
        ...(prepare ? { prepare: true } : {}),
      });
    return readModel(prepareModel)
      .then((known) => (known.needsSession && canPrepare && !prepareModel && reqSeqRef.current === seq ? readModel(true) : known))
      .then((modelResult) => {
        if (reqSeqRef.current !== seq) return;
        if (modelResult.needsSession) {
          setNeedsSession(true);
          setBaseOptions((current) => {
            const options = new Map(current.filter((option) => option.category !== "thought_level").map((option) => [option.id, option]));
            for (const option of modelResult.options) {
              if (option.category !== "model") options.set(option.id, option);
            }
            return [...options.values()];
          });
          return;
        }
        const selectedModel = modelResult.options.find((option) => option.category === "model");
        if (selectedModel?.currentValue !== savedModel) {
          setBaseOptions(modelResult.options);
          setDefaults(Object.fromEntries(modelResult.options.map((option) => [option.id, option.currentValue])));
          const available = resolveSavedAgentOptions(targetAgentId, targetRealCwd, modelResult.options, bypassMemoryScope);
          if (selectedModel) delete available[selectedModel.id];
          for (const option of modelResult.options) {
            if (option.category === "thought_level") delete available[option.id];
          }
          setOverrides(available);
          return;
        }
        setBaseOptions(modelResult.options);
        setDefaults((current) => {
          const nextDefaults = { ...current };
          for (const option of modelResult.options) {
            if (option.category !== "model") nextDefaults[option.id] = option.currentValue;
          }
          return nextDefaults;
        });
        const mergedSaved = resolveSavedAgentOptions(targetAgentId, targetRealCwd, modelResult.options, bypassMemoryScope);
        setOverrides((current) => {
          const updated = { ...current };
          for (const option of modelResult.options.filter((option) => option.category === "thought_level")) {
            delete updated[option.id];
            const value = mergedSaved[option.id];
            if (value) updated[option.id] = value;
          }
          return updated;
        });
      })
      .catch((error) => {
        if (reqSeqRef.current !== seq) return;
        setOptionsError(errorMessage(error));
      });
  };

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    setOptionsError(null);
    if (!agent || agent.auth.state === "required" || missingFolder) {
      setBaseOptions([]);
      setDefaults({});
      setCommands([]);
      setOverrides({});
      setNeedsSession(false);
      setLoadingOptions(false);
      return;
    }
    setLoadingOptions(true);
    setBaseOptions([]);
    setDefaults({});
    setCommands([]);
    setNeedsSession(false);
    setOverrides({});
    client()
      .request("agents.options", { agentId: agent.id, ...(effectiveCwd ? { cwd: effectiveCwd } : {}) })
      .then((result) => {
        if (reqSeqRef.current !== seq) return;
        // The controls are always there. Reading them for the first time starts a session that the core
        // removes again.
        if (result.needsSession && canPrepare) {
          return client()
            .request("agents.options", { agentId: agent.id, ...(effectiveCwd ? { cwd: effectiveCwd } : {}), prepare: true })
            .then((prepared) => {
              if (reqSeqRef.current === seq) return hydrateLoadedOptions(agent.id, effectiveCwd, realProjectCwd, prepared, seq, true);
            });
        }
        return hydrateLoadedOptions(agent.id, effectiveCwd, realProjectCwd, result, seq);
      })
      .catch((error) => {
        if (reqSeqRef.current === seq) setOptionsError(errorMessage(error));
      })
      .finally(() => {
        if (reqSeqRef.current === seq) {
          setOptionsReadyFor(optionContext);
          setLoadingOptions(false);
        }
      });
  }, [agent?.id, agent?.auth.state, agent?.version, effectiveCwd, realProjectCwd, bypassMemoryScope, missingFolder, optionsAttempt, optionsRevision]);

  const options = useMemo(
    () =>
      baseOptions.map((option) => {
        const value = overrides[option.id];
        return value && option.choices.some((choice) => choice.value === value) ? { ...option, currentValue: value } : option;
      }),
    [baseOptions, overrides],
  );
  const model = options.find((option) => option.category === "model");
  const modelMemory = agent && getPrefs().agentOptions?.[agent.id];
  const savedModel = modelMemory && (modelMemory.model ?? modelMemory.options?.[model?.id ?? "model"]);
  const missingModel = !!savedModel && model?.currentValue !== savedModel && defaultModelAcceptedFor !== optionContext;

  const missingModelMessage = model && savedModel && !model.choices.some((choice) => choice.value === savedModel)
    ? t("composer.modelWithdrawn", { agent: agent?.name ?? "" })
    : t("composer.modelUnavailable");

  const prepareOptions = () => {
    if (!agent) return;
    const seq = ++reqSeqRef.current;
    setLoadingOptions(true);
    client()
      .request("agents.options", { agentId: agent.id, ...(effectiveCwd ? { cwd: effectiveCwd } : {}), prepare: true })
      .then((result) => {
        if (reqSeqRef.current !== seq) return;
        setOptionsError(null);
        return hydrateLoadedOptions(agent.id, effectiveCwd, realProjectCwd, result, seq, true);
      })
      .catch((error) => toast.error(errorMessage(error)))
      .finally(() => {
        if (reqSeqRef.current === seq) setLoadingOptions(false);
      });
  };

  const changeOption = (optionId: string, value: string, level?: { optionId: string; value: string }) => {
    const changed = baseOptions.find((option) => option.id === optionId);
    if (!agent || !changed) return;
    if (changed.category !== "model") {
      setOverrides((current) => ({ ...current, [optionId]: value }));
      rememberAgentOption(agent.id, realProjectCwd, changed, value, defaults[optionId], model?.currentValue, bypassMemoryScope);
      return;
    }
    // The new model's options are read next and come back with the effort remembered for it.
    if (level) {
      const effort = { id: level.optionId, category: "thought_level", choices: [] };
      rememberAgentOption(agent.id, realProjectCwd, effort, level.value, undefined, value, bypassMemoryScope);
    }
    const seq = ++reqSeqRef.current;
    setLoadingOptions(true);
    client()
      .request("agents.options", {
        agentId: agent.id,
        ...(effectiveCwd ? { cwd: effectiveCwd } : {}),
        selected: { [optionId]: value },
        ...(canPrepare ? { prepare: true } : {}),
      })
      .then((result) => {
        if (reqSeqRef.current !== seq) return;
        if (!canPrepare && result.needsSession) {
          setDefaultModelAcceptedFor(null);
          setNeedsSession(true);
          setBaseOptions((options) => options.filter((option) => option.category !== "thought_level"));
          setOverrides((current) => {
            const next = { ...current, [optionId]: value };
            for (const option of baseOptions) if (option.category === "thought_level") delete next[option.id];
            return next;
          });
          rememberAgentOption(agent.id, realProjectCwd, changed, value, defaults[optionId], value, bypassMemoryScope);
          return;
        }
        const applied = result.options.find((option) => option.id === optionId);
        if (result.needsSession || !applied) throw new Error(t("composer.modelUnavailable"));
        if (applied.currentValue !== value) {
          toast.error(t("composer.modelWithdrawn", { agent: agent.name }));
          return hydrateLoadedOptions(agent.id, effectiveCwd, realProjectCwd, result, seq);
        }
        setDefaultModelAcceptedFor(null);
        rememberAgentOption(agent.id, realProjectCwd, changed, value, defaults[optionId], value, bypassMemoryScope);
        setBaseOptions(result.options);
        setCommands(result.commands);
        setNeedsSession(false);
        setDefaults((current) => {
          const nextDefaults = { ...current };
          for (const option of result.options) {
            if (option.category !== "model" || !(option.id in nextDefaults)) nextDefaults[option.id] = option.currentValue;
          }
          return nextDefaults;
        });
        const rememberedForModel = resolveSavedAgentOptions(agent.id, realProjectCwd, result.options, bypassMemoryScope);
        setOverrides((current) => {
          const kept: Record<string, string> = {};
          for (const [id, chosen] of Object.entries(current)) {
            const option = result.options.find((o) => o.id === id);
            if (option?.choices.some((choice) => choice.value === chosen)) kept[id] = chosen;
          }
          for (const option of result.options) {
            if (option.category === "thought_level") {
              const savedLevel = rememberedForModel[option.id];
              if (savedLevel) kept[option.id] = savedLevel;
              else delete kept[option.id];
            }
          }
          kept[optionId] = value;
          return kept;
        });
      })
      .catch((error) => {
        if (reqSeqRef.current === seq) toast.error(errorMessage(error));
      })
      .finally(() => {
        if (reqSeqRef.current === seq) setLoadingOptions(false);
      });
  };

  const chooseProject = async (path: string) => {
    try {
      const added = await actions.addProject(path);
      selectCwd(added.path);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const needsSignIn = agent?.auth.state === "required";
  const remoteClient = useStore((s) => s.app?.remoteClient ?? false);
  const unknownFolder = remoteClient && !!effectiveCwd && !selectedProject;
  const sendBlocked = needsSignIn ? t("composer.needsSignIn")
    : unknownFolder ? t("remote.knownProject")
      : missingFolder ? t("sidebar.missing")
        : loadingOptions || optionsReadyFor !== optionContext ? t("common.loading")
          : missingModel ? missingModelMessage : null;
  const agentName = agent?.name ?? "";
  const outgoing = useStore((s) => shownOutgoing(s, draftKey));
  const offered = useKnownCommands(agent?.id, commands);

  const start = async (content: ContentBlock[]) => {
    if (!agent) return;
    const changed: Record<string, string> = {};
    for (const [id, value] of Object.entries(overrides)) {
      const option = options.find((o) => o.id === id);
      if (option?.currentValue === value && value !== defaults[id]) changed[id] = value;
    }
    savePrefs({ lastAgent: agent.id, ...(realProjectCwd ? { lastProject: realProjectCwd } : {}) });
    await actions.start(agent.id, effectiveCwd ?? "", content, changed);
  };
  // `/plan` changes the mode first and sends with the render that has it.
  const run = useRef({ changeOption, start });
  run.current = { changeOption, start };
  const planOptionId = options.find((option) => option.category === "mode" && option.choices.some((choice) => choice.value === "plan"))?.id;
  const localCommands = useMemo((): LocalCommand[] => {
    if (!planOptionId) return [];
    return [
      {
        name: "plan",
        description: t("command.plan"),
        takesText: true,
        run: (text) => {
          run.current.changeOption(planOptionId, "plan");
          if (!text) return;
          actions.updateDraft(draftKey, (current) => ({ ...current, text }));
          requestAnimationFrame(() => void actions.sendDraft(draftKey, (content) => run.current.start(content)));
        },
      },
    ];
  }, [planOptionId, draftKey, t]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TitleBar>
        <UpdateButton className="ms-auto me-1" />
      </TitleBar>
      <div className="sheet flex min-h-0 flex-1 flex-col px-(--workspace-gutter) pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        {outgoing ? (
          <div className="mx-auto min-h-0 w-full max-w-(--chat-content-max-width) flex-1 overflow-y-auto pt-6 pb-8">
            <OutgoingMessage key={outgoing.id} message={outgoing} agentName={agentName} />
          </div>
        ) : (
          <div className="mx-auto flex min-h-0 w-full max-w-(--chat-content-max-width) flex-1 flex-col items-center justify-center gap-6 overflow-y-auto py-6 text-center">
            <VerreMark className="size-14" />
            <h1 title={effectiveCwd ? tildePath(effectiveCwd, home) : undefined} className="max-w-full text-2xl tracking-tight wrap-anywhere text-foreground">
              {selectedName ? t("new.greetingProject", { name: selectedName }) : t("new.greeting")}
            </h1>
            {effectiveCwd && duplicateProjectName ? <p className="-mt-4 max-w-full truncate font-mono text-xs text-muted-foreground">{tildePath(effectiveCwd, home)}</p> : null}
            {missingAgent ? <p className="-mt-3 max-w-md text-sm text-muted-foreground">{missingAgent.error ?? t("new.agentMissing", { agent: missingAgent.name })}</p> : null}
          </div>
        )}
        {needsSignIn && agent ? <SignInCard key={agent.id} agent={agent} /> : null}
        <Composer
          key={draftKey}
          draftKey={draftKey}
          agentName={agentName}
          cwd={effectiveCwd}
          options={options}
          commands={offered}
          localCommands={localCommands}
          onOptionChange={changeOption}
          onRefreshOptions={!loadingOptions && !needsSignIn && !missingFolder && canPrepare ? prepareOptions : undefined}
          onSubmit={start}
          imageInput={agent?.capabilities.imageInput ?? false}
          agent={agent}
          readOnly={!agent}
          sendBlocked={sendBlocked}
          placeholder={t("composer.placeholderNew")}
          autoFocus
          leading={
            <>
              {loadingOptions ? <Spinner className="mx-1.5 size-3.5 text-muted-foreground" /> : null}
              {optionsError && !loadingOptions && agent ? (
                <button
                  type="button"
                  title={optionsError}
                  onClick={() => setOptionsAttempt((attempt) => attempt + 1)}
                  className={cn(composerControlClass, "text-destructive-foreground")}
                >
                  <RefreshCwIcon />
                  <span>{t("composer.optionsFailed")}</span>
                </button>
              ) : null}
              {needsSession && !loadingOptions && agent && !canPrepare ? (
                <span className="text-xs text-muted-foreground">{t("composer.optionsAfterSend")}</span>
              ) : null}
              {needsSession && !loadingOptions && canPrepare ? (
                <button
                  type="button"
                  onClick={prepareOptions}
                  className={composerControlClass}
                >
                  <SlidersHorizontalIcon />
                  <span>{t("composer.loadOptions")}</span>
                </button>
              ) : null}
              {missingModel && !loadingOptions && !needsSignIn ? (
                <button
                  type="button"
                  title={missingModelMessage}
                  onClick={() => setDefaultModelAcceptedFor(optionContext)}
                  className={composerControlClass}
                >
                  {t("composer.useDefaultModel")}
                </button>
              ) : null}
            </>
          }
          above={
            <>
              <HostTag />
              <ProjectPicker
                projects={visibleProjects}
                allProjects={projects}
                value={effectiveCwd}
                home={home}
                activityDays={activityDays}
                onChange={selectCwd}
                onAddFolder={() => setBrowsing(true)}
              />
              {effectiveCwd && !missingFolder && worktreesResult?.isRepo ? (
                <WorktreePicker list={worktrees} cwd={effectiveCwd} home={home} onChange={selectCwd} />
              ) : null}
            </>
          }
        />
      </div>
      <FolderBrowser open={browsing} onOpenChange={setBrowsing} onChoose={(path) => void chooseProject(path)} />
    </div>
  );
}

function WorktreePicker({
  list,
  cwd,
  home,
  onChange,
}: {
  list: WorktreeInfo[];
  cwd: string;
  home: string | undefined;
  onChange: (path: string) => void;
}) {
  const t = useT();
  const current = list.find((wt) => samePath(wt.path, cwd)) ?? list.find((wt) => wt.isCurrent);
  const label = (wt: WorktreeInfo) => wt.branch ?? (wt.detached && wt.head ? wt.head.slice(0, 7) : basename(wt.path));
  return (
    <Menu>
      <MenuTrigger className={cn(composerControlClass, "min-w-0 max-w-[14rem] shrink")} aria-label={t("worktree.switch")} title={current ? label(current) : undefined}>
        <LaptopIcon className="shrink-0" />
        <span className="min-w-0 truncate">{current && !current.isMain ? label(current) : t("new.localCheckout")}</span>
        <ChevronDownIcon className="-me-1 size-3 opacity-70" />
      </MenuTrigger>
      <MenuPopup side="top" align="start" className="w-80">
        <MenuGroupLabel>{t("worktree.switch")}</MenuGroupLabel>
        <MenuRadioGroup
          value={current?.path ?? ""}
          onValueChange={(value) => {
            const path = String(value);
            if (path && !samePath(path, cwd)) onChange(path);
          }}
        >
          {list.map((wt) => (
            <MenuRadioItem key={wt.path} value={wt.path} className="items-start py-1.5">
              <span className="flex min-w-0 flex-col">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-mono text-xs">{label(wt)}</span>
                  {wt.isMain ? <span className="shrink-0 text-2xs text-muted-foreground">{t("worktree.main")}</span> : null}
                  {wt.detached ? <span className="shrink-0 text-2xs text-muted-foreground">{t("worktree.detached")}</span> : null}
                </span>
                <span className="truncate font-mono text-[11px] text-muted-foreground" title={wt.path}>
                  {tildePath(wt.path, home)}
                </span>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

export function SignInCard({ agent, onDone }: { agent: AgentInfo; onDone?: () => void }) {
  const t = useT();
  return (
    <div className="mx-auto mb-3 w-full max-w-(--chat-content-max-width) rounded-xl border border-warning/40 bg-warning-surface/60 px-4 py-3">
      <div className="flex items-start gap-3">
        <KeyRoundIcon className="mt-0.5 size-5 shrink-0 text-warning" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{t("composer.needsSignIn")}</div>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("composer.signInHint", { agent: agent.name })}</p>
          <div className="mt-2.5">
            <SignInMethods agent={agent} onDone={onDone} />
          </div>
        </div>
      </div>
    </div>
  );
}
