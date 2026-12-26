import { ExternalLinkIcon } from "lucide-react";
import { useT } from "~/i18n";
import { useHostName } from "~/state/hosts";
import { useStore } from "~/state/store";
import { Group, Row } from "./kit";

const REPOSITORY = "winbeau/agy-ui";

export function AboutSection() {
  const t = useT();
  const app = useStore((s) => s.device);
  const shown = useStore((s) => s.app);
  const host = useHostName();
  return (
    <>
      <Group title={t("app.name")}>
        <Row setting="version">
          <Value>{app?.version}</Value>
        </Row>
        <Row setting="host">
          <Value>
            {app?.hostname} · {app?.platform}
          </Value>
        </Row>
        <Row setting="protocol">
          <Value>v{app?.protocolVersion}</Value>
        </Row>
        <Row setting="source">
          <a
            href={`https://github.com/${REPOSITORY}`}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            {REPOSITORY}
            <ExternalLinkIcon aria-hidden className="size-3" />
          </a>
        </Row>
      </Group>
      {host && shown ? (
        <Group>
          <Row label={t("settings.version")} host>
            <Value>
              {shown.version} · {shown.hostname} · {shown.platform}
            </Value>
          </Row>
        </Group>
      ) : null}
    </>
  );
}

function Value({ children }: { children: React.ReactNode }) {
  return <span className="font-mono text-xs text-muted-foreground select-text">{children}</span>;
}
