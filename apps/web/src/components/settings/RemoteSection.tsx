import { CircleCheckIcon, ExternalLinkIcon, PencilIcon, ServerIcon, SmartphoneIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { client } from "~/api/client";
import { hostId } from "~/api/hosts";
import type { RemoteSetParams } from "~/api/bindings/RemoteSetParams";
import type { TailscaleStatus } from "~/api/bindings/TailscaleStatus";
import type { HostCheck, Pairing, SavedHost } from "~/api/types";
import { useT } from "~/i18n";
import { relativeTime } from "~/lib/format";
import { cn, copyText } from "~/lib/utils";
import { activityOf, useHosts } from "~/state/hosts";
import { removeRecentHost, usePrefs } from "~/state/prefs";
import { switchHost, useRemoteDevice, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { useNow } from "../hooks";
import { QrCodeSvg } from "../QrCode";
import { Button } from "../ui/button";
import { Dialog, DialogDescription, DialogPopup, DialogTitle, Tip } from "../ui/overlay";
import { Badge, Input, Spinner } from "../ui/primitives";
import { Disclosure, Group, Notice, Pending, Row, Select, SwitchRow } from "./kit";
import { useSettings } from "./useSettings";

const HOST_STATES = {
  ready: { variant: "success", label: "host.online" },
  offline: { variant: "outline", label: "host.offline" },
  unpaired: { variant: "warning", label: "host.unpaired" },
  incompatible: { variant: "warning", label: "host.incompatible" },
} as const;

function hostOrigin(address: string) {
  try {
    const url = new URL(address.trim());
    return url.protocol === "https:" && url.hostname && !url.username && !url.password && url.href === `${url.origin}/` ? url.origin : null;
  } catch {
    return null;
  }
}

function OtherHosts() {
  const t = useT();
  const hosts = useHosts((s) => s.hosts);
  const recentHosts = usePrefs((s) => s.recentHosts);
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const earlier = recentHosts.filter((origin) => !hosts.some((host) => host.address === origin));

  const enterCode = (origin: string) => {
    setAddress(origin);
    codeRef.current?.focus();
  };
  const add = async () => {
    const origin = hostOrigin(address);
    if (!origin) {
      toast.error(t("settings.hostInvalid"));
      return;
    }
    setBusy(true);
    try {
      const host = await client().request("hosts.add", { address: origin, code: code.trim() });
      if (recentHosts.includes(origin)) removeRecentHost(origin);
      setAddress("");
      setCode("");
      toast.success(t("settings.hostAdded", { host: host.name }));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group setting="otherHosts" note={t("settings.hostHint")}>
        {hosts.map((host) => <SavedHostRow key={host.id} host={host} onPair={() => enterCode(host.address)} />)}
        <form
          className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy && address.trim() && code.trim()) void add();
          }}
        >
            <Input
              className="min-w-0 sm:flex-[3]"
              aria-label={t("settings.hostAddress")}
              type="url"
              autoCapitalize="none"
              spellCheck={false}
              disabled={busy}
              placeholder="https://host.example"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
            <Input
              ref={codeRef}
              className="min-w-0 sm:flex-[2]"
              aria-label={t("settings.hostCode")}
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              placeholder={t("settings.hostCode")}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <Button type="submit" variant="outline" className="self-end sm:self-auto" disabled={!address.trim() || !code.trim() || busy}>
              {busy ? <Spinner className="size-3.5" /> : null}
              {t("settings.connectHost")}
            </Button>
        </form>
        {earlier.map((origin) => (
          <Row key={origin} label={<span className="break-all font-mono text-xs">{origin}</span>}>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => enterCode(origin)}>
              {t("settings.connectHost")}
            </Button>
            <Button size="icon-sm" variant="ghost-muted" aria-label={t("settings.hostRemove")} disabled={busy} onClick={() => removeRecentHost(origin)}>
              <XIcon />
            </Button>
          </Row>
        ))}
    </Group>
  );
}

function SavedHostRow({ host, onPair }: { host: SavedHost; onPair: () => void }) {
  const t = useT();
  const shown = host.id === hostId;
  const watched = useHosts((s) => activityOf(s.activity, host.id).connection);
  const own = useStore((s) => s.connection);
  const connected = (shown ? own : watched) === "open";
  const [check, setCheck] = useState<HostCheck | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (connected) {
      setCheck(null);
      return;
    }
    let cancelled = false;
    void client()
      .request("hosts.check", { id: host.id })
      .then((result) => !cancelled && setCheck(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [connected, host.id, host.address]);

  const rename = async () => {
    const next = name?.trim();
    setName(null);
    if (!next || next === host.name) return;
    await client().request("hosts.rename", { id: host.id, name: next }).catch((error) => toast.error(errorMessage(error)));
  };
  const remove = async () => {
    setBusy(true);
    try {
      const { revoked } = await client().request("hosts.remove", { id: host.id });
      if (!revoked) toast.info(t("settings.hostNotRevoked", { host: host.name }));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
      setRemoving(false);
    }
  };
  const state = connected ? "ready" : check?.state;
  return (
    <>
      <Row
        label={
          name === null ? (
            <span className="flex min-w-0 items-center gap-2">
              <ServerIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{host.name}</span>
              {state ? <Badge variant={HOST_STATES[state].variant}>{t(HOST_STATES[state].label)}</Badge> : <Spinner className="size-3.5 text-muted-foreground" />}
            </span>
          ) : (
            <Input
              autoFocus
              aria-label={t("thread.rename")}
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => void rename()}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setName(null);
                }
              }}
            />
          )
        }
        hint={<>
          <span className="break-all font-mono">{host.address}</span>
          {state === "offline" && check?.message ? <span className="mt-0.5 block break-words">{check.message}</span> : null}
        </>}
      >
        {state === "unpaired" ? (
          <Button size="sm" variant="outline" onClick={onPair}>{t("settings.hostCode")}</Button>
        ) : !shown ? (
          <Button size="sm" variant="outline" onClick={() => void switchHost(host.id)}>{t("settings.hostOpen")}</Button>
        ) : null}
        <Tip label={t("thread.rename")}>
          <Button size="icon-sm" variant="ghost-muted" aria-label={t("thread.rename")} onClick={() => setName(host.name)}>
            <PencilIcon />
          </Button>
        </Tip>
        <Tip label={t("settings.hostRemove")}>
          <Button size="icon-sm" variant="ghost-muted" aria-label={t("settings.hostRemove")} onClick={() => setRemoving(true)}>
            <XIcon />
          </Button>
        </Tip>
      </Row>
      <Dialog open={removing} onOpenChange={(open) => !busy && setRemoving(open)}>
        <DialogPopup className="max-w-md">
          <div className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1.5 pe-8">
              <DialogTitle>{t("settings.hostRemoveTitle", { host: host.name })}</DialogTitle>
              <DialogDescription>{t("settings.hostRemoveBody", { host: host.name })}</DialogDescription>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setRemoving(false)}>{t("common.cancel")}</Button>
              <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
                {busy ? <Spinner className="size-3.5" /> : null}
                {t("settings.hostRemove")}
              </Button>
            </div>
          </div>
        </DialogPopup>
      </Dialog>
    </>
  );
}

export function RemoteSection() {
  const t = useT();
  const remote = useStore((s) => s.remote);
  const remoteClient = useRemoteDevice();
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [externalUrl, setExternalUrl] = useState("");
  const [selectedLanAddress, setSelectedLanAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestedPairing = useRef(false);
  const statusSeq = useRef(0);
  const busyCount = useRef(0);
  const focusRefreshInFlight = useRef(false);
  const lastFocusRefreshAt = useRef(0);
  const now = useNow(1000);

  const beginAction = () => {
    busyCount.current += 1;
    setBusy(true);
  };
  const endAction = () => {
    busyCount.current = Math.max(0, busyCount.current - 1);
    if (busyCount.current === 0) setBusy(false);
  };

  const refresh = () => {
    const seq = ++statusSeq.current;
    setError(null);
    beginAction();
    client()
      .request("remote.status", {})
      .then((status) => {
        if (seq === statusSeq.current) useStore.setState({ remote: status });
      })
      .catch((failure) => {
        if (seq === statusSeq.current) setError(errorMessage(failure));
      })
      .finally(endAction);
  };
  useEffect(refresh, []);

  const set = (params: RemoteSetParams) => {
    const seq = ++statusSeq.current;
    setError(null);
    beginAction();
    client()
      .request("remote.set", params)
      .then((status) => {
        if (seq !== statusSeq.current) return;
        useStore.setState({ remote: status });
        if (!status.enabled) setPairing(null);
      })
      .catch((failure) => {
        if (seq === statusSeq.current) setError(errorMessage(failure));
      })
      .finally(endAction);
  };

  const createPairing = (manageHost = false) => {
    setError(null);
    beginAction();
    client()
      .request("remote.createPairing", { manageHost })
      .then((result) => {
        useStore.setState((state) => ({
          remote: state.remote && { ...state.remote, pairingExpiresAt: result.expiresAt },
        }));
        setPairing(result);
      })
      .catch((failure) => setError(errorMessage(failure)))
      .finally(endAction);
  };

  const address = remote?.externalUrl ?? remote?.tailscale.serveUrl ?? remote?.lanUrl;
  const lanInterfaces = remote?.lanInterfaces ?? [];
  const selectedLan = lanInterfaces.find((iface) => iface.address === selectedLanAddress) ?? lanInterfaces[0] ?? null;
  const tailscaleSetup = !!remote && !remoteClient && !address && !tailscaleReady(remote.tailscale);
  const autoRefreshOnFocus = !!remote && !remoteClient && !address;
  useEffect(() => {
    if (!autoRefreshOnFocus) return;
    const recheck = () => {
      const nowMs = Date.now();
      if (busyCount.current > 0 || focusRefreshInFlight.current || nowMs - lastFocusRefreshAt.current < 3000) return;
      focusRefreshInFlight.current = true;
      lastFocusRefreshAt.current = nowMs;
      const seq = ++statusSeq.current;
      void client()
        .request("remote.status", {})
        .then((status) => {
          if (seq === statusSeq.current) useStore.setState({ remote: status });
        })
        .catch(() => undefined)
        .finally(() => {
          focusRefreshInFlight.current = false;
        });
    };
    window.addEventListener("focus", recheck);
    return () => window.removeEventListener("focus", recheck);
  }, [autoRefreshOnFocus]);
  useEffect(() => {
    if (address && !remoteClient && !requestedPairing.current && new URLSearchParams(location.search).get("pairing") === "1") {
      requestedPairing.current = true;
      createPairing();
    }
  }, [address, remoteClient]);

  if (!remote) return <Pending error={error} onRetry={refresh} />;
  const tailscale = remote.tailscale;
  const visiblePairing = pairing && pairing.expiresAt === remote.pairingExpiresAt ? pairing : null;
  return (
    <>
      {remoteClient ? null : <>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Group title={t("settings.group.connection")}>
          {remote.enabled ? <Row
            setting="remoteActive"
            hint={address ? <>
              <span className="break-all font-mono select-text">{address}</span>
              {remote.lanUrl ? <span className="mt-0.5 block text-warning-foreground">{t("settings.lanActiveHint")}</span> : null}
            </> : t("settings.tailscaleStopped")}
          >
            <Button size="sm" variant="outline" disabled={busy} onClick={() => set({ enabled: false, tailscaleServe: false, lan: false })}>
              {t("settings.remoteStop")}
            </Button>
          </Row> : null}
          {!address ? <Row setting="tailscale">
            <Badge variant={!tailscale.installed ? "error" : tailscale.running ? "success" : "warning"}>
              {!tailscale.installed ? t("settings.tailscaleMissing") : tailscale.running ? t("settings.tailscaleRunning") : t("settings.tailscaleStopped")}
            </Badge>
            {tailscale.running ? <Button size="sm" variant="outline" disabled={busy} onClick={() => set({ enabled: true, tailscaleServe: true, lan: false })}>
              {t("settings.tailscaleServe")}
            </Button> : <Button size="sm" variant="outline" disabled={busy} onClick={refresh}>
              {t("settings.remoteRefresh")}
            </Button>}
          </Row> : null}
          {tailscaleSetup ? <TailscaleSetup tailscale={tailscale} /> : null}
          {!address ? <Row setting="lan">
              {lanInterfaces.length > 1 && selectedLan ? (
                <Select
                  label={t("settings.lanInterface")}
                  value={selectedLan.address}
                  disabled={busy}
                  onChange={setSelectedLanAddress}
                  options={lanInterfaces.map((iface) => ({ value: iface.address, label: iface.name, detail: iface.address }))}
                />
              ) : null}
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  set({
                    enabled: true,
                    tailscaleServe: false,
                    lan: true,
                    ...(selectedLan ? { lanAddress: selectedLan.address } : {}),
                  })
                }
              >
                {t("settings.remoteStart")}
              </Button>
          </Row> : null}
          {!address ? <form data-setting="remoteProxy" tabIndex={-1} className="flex flex-col gap-2 px-3 py-2.5 outline-none" onSubmit={(event) => {
            event.preventDefault();
            if (!busy && externalUrl.trim()) set({ enabled: true, tailscaleServe: false, lan: false, externalUrl: externalUrl.trim() });
          }}>
            <div>
              <label htmlFor="remote-proxy-url" className="text-sm">{t("settings.remoteProxy")}</label>
              <p id="remote-proxy-target" className="mt-0.5 text-xs text-muted-foreground select-text">
                {t("settings.remoteProxyTarget", { target: `http://127.0.0.1:${remote.port}` })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Input
                id="remote-proxy-url"
                type="url"
                aria-label={t("settings.remoteProxyUrl")}
                aria-describedby="remote-proxy-target"
                placeholder="https://verre.example.com"
                autoCapitalize="none"
                spellCheck={false}
                disabled={busy}
                value={externalUrl}
                onChange={(event) => setExternalUrl(event.target.value)}
              />
              <Button variant="outline" type="submit" disabled={busy || !externalUrl.trim()}>
                {t("settings.remoteStart")}
              </Button>
            </div>
          </form> : null}
          <RemoteResumeSetting error={remote.resumeError} />
        </Group>
      </>}

      <Group setting="devices">
        {!remoteClient && address ? <>
          <Row setting="pairDevice" hint={address.startsWith("https://") ? t("settings.mobileHint") : undefined}>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => createPairing()}>
              <SmartphoneIcon />
              {visiblePairing ? t("settings.newCode") : t("settings.pairDevice")}
            </Button>
          </Row>
          {visiblePairing ? (
            <div className="flex flex-col items-center gap-5 px-3 py-5 sm:flex-row sm:items-start">
              {visiblePairing.expiresAt > now ? <>
                {visiblePairing.url ? <QrCodeSvg value={visiblePairing.url} size={148} margin={4} /> : null}
                <div className="flex min-w-0 flex-col items-center gap-2 sm:items-start">
                  {visiblePairing.manageHost ? <Badge variant="warning">{t("settings.manageHost")}</Badge> : null}
                  <div className={cn("break-all font-mono font-semibold tabular-nums select-text", visiblePairing.manageHost ? "text-xl tracking-wider" : "text-3xl tracking-[0.2em]")}>
                    {visiblePairing.code}
                  </div>
                  <p className="text-center text-xs text-muted-foreground sm:text-start">
                    {t("settings.pairHint", { time: countdown(visiblePairing.expiresAt - now) })}
                  </p>
                  {visiblePairing.url ? <Button size="sm" variant="outline" onClick={() => {
                    void copyText(visiblePairing.url!).then((ok) => ok && toast.success(t("common.copied")));
                  }}>{t("settings.remoteCopyLink")}</Button> : null}
                </div>
              </> : <p className="text-sm text-muted-foreground">{t("settings.pairExpired")}</p>}
            </div>
          ) : null}
          {address.startsWith("https://") ? <Disclosure label={t("settings.manageHost")}>
            <Row label={<span className="text-xs text-warning-foreground">{t("settings.manageWarning")}</span>}>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => createPairing(true)}>
                {t("settings.manageCode")}
              </Button>
            </Row>
          </Disclosure> : null}
        </> : null}
        {remote.devices.length === 0 ? <Row label={<span className="text-muted-foreground">{t("settings.noDevices")}</span>} /> : null}
        {remote.devices.map((device) => (
          <Row
            key={device.id}
            label={
              <span className="flex flex-wrap items-center gap-2">
                <SmartphoneIcon className="size-4 text-muted-foreground" />
                {device.name}
                {device.manageHost ? <Badge variant="warning">{t("settings.manageHost")}</Badge> : null}
                {device.current ? <Badge variant="info">{t("settings.thisDevice")}</Badge> : null}
              </span>
            }
            hint={device.lastSeenAt ? t("settings.lastSeen", { time: relativeTime(device.lastSeenAt, t) }) : t("settings.neverSeen")}
          >
            <Button
              size="sm"
              variant="destructive-outline"
              onClick={() =>
                void client()
                  .request("remote.revokeDevice", { deviceId: device.id })
                  .then((status) => useStore.setState({ remote: status }))
                  .catch((error) => toast.error(errorMessage(error)))
              }
            >
              {t("settings.revoke")}
            </Button>
          </Row>
        ))}
      </Group>
      {!remoteClient ? <OtherHosts /> : null}
    </>
  );
}

function tailscaleReady(tailscale: TailscaleStatus) {
  return tailscale.installed && tailscale.running && tailscale.httpsReady;
}

/** First-run checklist; Verre can see whether the first two steps are done. */
function TailscaleSetup({ tailscale }: { tailscale: TailscaleStatus }) {
  const t = useT();
  const steps = [
    {
      done: tailscale.installed && tailscale.running,
      text: t("settings.tailscaleStepInstall"),
      link: { href: "https://tailscale.com/download", label: t("settings.tailscaleDownload") },
    },
    {
      done: tailscale.httpsReady,
      text: t("settings.tailscaleStepHttps"),
      link: { href: "https://login.tailscale.com/admin/dns", label: t("settings.tailscaleDnsSettings") },
    },
    {
      done: false,
      text: t("settings.tailscaleStepServe", { serve: t("settings.tailscaleServe"), pair: t("settings.pairDevice") }),
    },
  ];
  return (
    <div className="px-3 py-3 text-xs text-muted-foreground">
      <ol className="grid gap-2">
        {steps.map((step, index) => (
          <li key={index} className="flex items-start gap-2">
            {step.done ? (
              <CircleCheckIcon role="img" aria-label={t("settings.tailscaleStepDone")} className="mt-px size-3.5 shrink-0 text-success" />
            ) : (
              <span aria-hidden className="mt-px flex size-3.5 shrink-0 items-center justify-center rounded-full border border-border text-[0.5625rem] font-medium tabular-nums">
                {index + 1}
              </span>
            )}
            <span className="min-w-0 text-pretty">
              {step.text}
              {step.link ? <>
                {" "}
                <a
                  href={step.link.href}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 whitespace-nowrap text-foreground underline-offset-2 hover:underline"
                >
                  {step.link.label}
                  <ExternalLinkIcon aria-hidden className="size-3" />
                </a>
              </> : null}
            </span>
          </li>
        ))}
      </ol>
      {tailscale.running && !tailscale.httpsReady ? (
        <p className="mt-2 text-pretty">{t("settings.tailscaleIpHint")}</p>
      ) : null}
    </div>
  );
}

function RemoteResumeSetting({ error }: { error: string | null }) {
  const t = useT();
  const { settings, update } = useSettings();
  const [saving, setSaving] = useState(false);
  return (
    <SwitchRow
      setting="remoteResume"
      hint={error ? <>
        {t("settings.remoteResumeHint")}
        <span role="alert" className="mt-0.5 block text-destructive-foreground">{t("settings.remoteResumeFailed", { error })}</span>
      </> : undefined}
      checked={settings?.remoteResume ?? false}
      disabled={!settings || saving}
      onChange={(remoteResume) => {
        setSaving(true);
        void update({ remoteResume }).finally(() => setSaving(false));
      }}
    />
  );
}

function countdown(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
