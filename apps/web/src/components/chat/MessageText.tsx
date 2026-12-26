import { QuoteIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useT } from "~/i18n";
import { messageParts, quoteLabel } from "~/lib/quote";
import { cn } from "~/lib/utils";
import { errorMessage, toast } from "~/state/toast";
import { Tip } from "../ui/overlay";
import { jumpToQuote } from "./quoteJump";

/** A quote in a sent message: short, and one click from where it came from. */
function QuotePill({ threadId, text }: { threadId: string; text: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const jump = async (origin: HTMLElement) => {
    try {
      if (!(await jumpToQuote(threadId, text, origin))) setOpen((value) => !value);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  return (
    <>
      <Tip label={<span className="line-clamp-12 whitespace-pre-wrap">{text}</span>}>
        <button
          type="button"
          aria-label={t("quote.jump", { text: quoteLabel(text) })}
          onClick={(event) => void jump(event.currentTarget)}
          className="inline-flex max-w-full items-center gap-1 rounded-sm align-bottom text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <QuoteIcon className="size-3 shrink-0 fill-current" />
          <span className="truncate">{quoteLabel(text)}</span>
        </button>
      </Tip>
      {open ? <span className="my-1 block border-s-2 border-border ps-3 text-muted-foreground">{text}</span> : null}
    </>
  );
}

/** What a user wrote, with quoted text folded into pills. */
export function MessageText({ threadId, text, className }: { threadId: string; text: string; className?: string }) {
  const parts = useMemo(() => messageParts(text), [text]);
  return (
    <span className={cn("whitespace-pre-wrap wrap-anywhere", className)}>
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 ? " " : null}
          {part.kind === "quote" ? <QuotePill threadId={threadId} text={part.text} /> : part.text}
        </span>
      ))}
    </span>
  );
}
