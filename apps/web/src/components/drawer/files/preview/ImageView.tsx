import { useEffect, useState } from "react";
import { useT } from "~/i18n";
import { actions } from "~/state/store";
import { PanelNotice } from "../PanelNotice";

/** An image fitted to the panel; a click shows it in full. */
export function ImageView({ src, name }: { src: string; name: string }) {
  const t = useT();
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  if (broken) return <PanelNotice title={t("preview.loadFailed")} />;
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <button
        type="button"
        aria-label={t("image.expand")}
        onClick={() => actions.openLightbox({ src, alt: name, filename: name })}
        className="cursor-zoom-in rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <img src={src} alt={name} onError={() => setBroken(true)} className="max-h-[75vh] max-w-full rounded-lg border object-contain" />
      </button>
    </div>
  );
}
