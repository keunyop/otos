"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({
  title,
  className,
  heading,
  headerAction,
  onKeyDown,
  close,
  children,
}: {
  title: string;
  className?: string;
  heading?: ReactNode;
  headerAction?: ReactNode;
  onKeyDown?: React.KeyboardEventHandler<HTMLDialogElement>;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current;
    d?.showModal();
    d?.querySelector<HTMLElement>("[data-initial-focus]")?.focus({
      preventScroll: true,
    });
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modalHead">
        {heading ?? <h2>{title}</h2>}
        {headerAction}
        <button
          type="button"
          className="icon"
          data-initial-focus={heading ? "" : undefined}
          aria-label="Close dialog"
          onClick={close}
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
