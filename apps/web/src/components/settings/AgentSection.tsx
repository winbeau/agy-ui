import { KeyRoundIcon, RefreshCwIcon } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import type { AgentInfo, AgentSettings, Settings } from "~/api/types";
import { useT } from "~/i18n";
import { shortVersion } from "~/lib/format";
import { isShownAgent } from "~/lib/primaryAgent";
import { cn } from "~/lib/utils";
import { actions, useCanManageHost, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { QuotaLimits, quotaGroups, rateLimitSource } from "../chat/RateLimits";
import { useNow } from "../hooks";
import { SignInMethods } from "../SignIn";
import { Button } from "../ui/button";
import { Badge, Input, Spinner, Textarea } from "../ui/primitives";
import { VerreMark } from "../VerreMark";
import { parseEnv, useAgentDraft } from "./agentDraft";
import { Disclosure, displayPath, Field, Group, Notice, Row } from "./kit";
import { useSettings } from "./useSettings";

export function AgentSection() {
  const t = useT();
  const agents = useStore((s) => s.agents);
  const { settings, update } = useSettings();
  const [refreshing, setRefreshing] = useState(false);
  const remoteClient = useStore((s) => s.app?.remoteClient ?? false);
  const canManage = useCanManageHost();
  const agent = agents.find((entry) => isShownAgent(entry.id));
  return (
    <>
      {!canManage ? <Notice>{t("settings.remoteReadOnly")}</Notice> : null}
      <Group
        title={t("settings.group.installation")}
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={() => {
              setRefreshing(true);
              actions
                .refreshAgents()
                .catch((error) => toast.error(errorMessage(error)))
                .finally(() => setRefreshing(false));
            }}
          >
            {refreshing ? <Spinner className="size-3.5" /> : <RefreshCwIcon />}
            {t("settings.refreshAgents")}
          </Button>
        }
      >
        {agent ? (
          <AgentCard agent={agent} settings={settings?.agents[agent.id]} onSave={update} readOnly={remoteClient} />
        ) : (
          <Row label={<span className="text-muted-foreground">{t("settings.notInstalled")}</span>} />
        )}
      </Group>
      {agent?.installed && agent.rateLimits?.length ? (
        <Group title={t("usage.limits")}>
          <AgentRateLimits agent={agent} />
        </Group>
      ) : null}
      <Group title={t("settings.group.processes")}>
        <IdleReleaseSetting settings={settings} disabled={!canManage || !settings} onSave={update} />
      </Group>
    </>
  );
}

function IdleReleaseSetting({ settings, disabled, onSave }: { settings: Settings | null; disabled: boolean; onSave: (patch: unknown) => Promise<Settings | null> }) {
  const t = useT();
  const [idle, setIdle] = useState("");
  const saved = settings?.idleReleaseMinutes;
  useEffect(() => {
    if (saved !== undefined) setIdle(String(saved));
  }, [saved]);
  return (
    <Row setting="idleRelease">
      <Input
        type="number"
        min={0}
        disabled={disabled}
        value={idle}
        aria-label={t("settings.idleRelease")}
        onChange={(event) => setIdle(event.target.value)}
        onBlur={() => {
          const minutes = Math.max(0, Math.round(Number(idle) || 0));
          if (saved !== undefined && minutes !== saved) void onSave({ idleReleaseMinutes: minutes });
          else if (saved !== undefined) setIdle(String(saved));
        }}
        className="w-20 text-right tabular-nums"
      />
    </Row>
  );
}

function AgentCard({
  agent,
  settings,
  onSave,
  readOnly,
}: {
  agent: AgentInfo;
  settings: AgentSettings | undefined;
  onSave: (patch: unknown) => Promise<Settings | null>;
  readOnly: boolean;
}) {
  const t = useT();
  const current: AgentSettings = settings ?? { enabled: true, binaryPath: null, extraArgs: [], env: {} };
  const { binary, setBinary, args, setArgs, env, setEnv } = useAgentDraft(current);

  const provider = agent.auth.provider;
  let auth: ReactNode = null;
  if (provider && agent.auth.state !== "required") auth = <Badge variant="info">{t("settings.via", { provider })}</Badge>;
  else if (agent.auth.state === "ok") auth = <Badge variant="success">{agent.auth.account ?? t("settings.authOk")}</Badge>;
  else if (agent.auth.state === "required") {
    auth = (
      <Badge variant="warning">
        <KeyRoundIcon />
        {t("settings.authRequired")}
      </Badge>
    );
  }

  const save = () => {
    void onSave({
      agents: {
        [agent.id]: {
          enabled: true,
          binaryPath: binary.trim() || null,
          extraArgs: args.split("\n").map((a) => a.trim()).filter(Boolean),
          env: parseEnv(env),
        },
      },
    });
  };

  return (
    <>
      <div className="flex items-center gap-3 px-3 py-3">
        <VerreMark className="size-6" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">{agent.name}</span>
            {agent.version ? <span className="text-xs tabular-nums text-muted-foreground" title={agent.version}>{shortVersion(agent.version)}</span> : null}
            {agent.installed ? auth : <Badge variant="error">{t("settings.notInstalled")}</Badge>}
          </div>
          {provider ? (
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              {t("settings.routing", { provider })}
              {agent.auth.endpoint ? <span className="font-mono"> · {agent.auth.endpoint}</span> : null}
              {agent.auth.account ? <span> · {t("settings.localSignIn", { account: agent.auth.account })}</span> : null}
            </div>
          ) : null}
          <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={agent.path ?? undefined}>
            {displayPath(agent.path) || "—"}
          </div>
          {agent.error ? <div className="mt-0.5 text-xs text-destructive-foreground">{agent.error}</div> : null}
        </div>
      </div>
      {agent.installed && (agent.auth.state === "required" || (agent.auth.state !== "ok" && agent.auth.methods.length > 0)) ? (
        <div className={cn("flex flex-col gap-2 px-3 py-2.5", agent.auth.state === "required" && "bg-warning-surface/50")}>
          <span className="text-xs text-muted-foreground">{t(agent.auth.state === "required" ? "composer.signInHint" : "settings.signInOptional", { agent: agent.name })}</span>
          <SignInMethods agent={agent} size="xs" />
        </div>
      ) : null}
      <Disclosure id="agent" disabled={readOnly} label={`${t("settings.binaryOverride")} · ${t("settings.extraArgs")} · ${t("settings.env")}`}>
        <Field setting="binaryOverride">
          <Input value={binary} placeholder={agent.path ?? ""} aria-label={t("settings.binaryOverride")} onChange={(e) => setBinary(e.target.value)} className="font-mono text-xs sm:text-xs" />
        </Field>
        <div className="grid sm:grid-cols-2">
          <Field setting="extraArgs">
            <Textarea rows={3} value={args} aria-label={t("settings.extraArgs")} onChange={(e) => setArgs(e.target.value)} />
          </Field>
          <Field setting="env">
            <Textarea rows={3} value={env} aria-label={t("settings.env")} onChange={(e) => setEnv(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end px-3 pb-3">
          <Button size="sm" onClick={save}>
            {t("common.save")}
          </Button>
        </div>
      </Disclosure>
    </>
  );
}

function AgentRateLimits({ agent }: { agent: AgentInfo }) {
  const now = useNow(30_000);
  const source = useMemo(() => rateLimitSource(agent, now), [agent, now]);
  useEffect(() => void actions.refreshLimits().catch(() => undefined), []);
  return (
    <div className="flex flex-col gap-3.5 px-3 py-3 text-sm">
      <QuotaLimits groups={quotaGroups(source.limits)} source={source} />
    </div>
  );
}
