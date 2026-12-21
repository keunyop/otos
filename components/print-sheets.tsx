"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";

export function PrintSheets({
  pages,
  wholeSet = false,
}: {
  pages: string[];
  wholeSet?: boolean;
}) {
  // Keep the order at click time even if the setlist refreshes while loading.
  const [job, setJob] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const stack = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sheets = stack.current;
    if (!job || !sheets) return;
    let active = true;
    function finish() {
      active = false;
      setJob(null);
    }
    function failed() {
      if (!active) return;
      setError("Couldn’t load every sheet. Please try printing again.");
      finish();
    }
    let timer = window.setTimeout(failed, 90000);
    // Decode the actual print images, including pages the reader hasn't scrolled to.
    const images = Array.from(sheets.querySelectorAll("img"));
    Promise.all(images.map((img) => img.decode()))
      .then(() => {
        if (!active) return;
        window.clearTimeout(timer);
        sheets.dataset.ready = "";
        window.addEventListener("afterprint", finish, { once: true });
        // Some browsers return from print() before the dialog closes.
        timer = window.setTimeout(finish, 300000);
        try {
          window.print();
        } catch {
          setError("Couldn’t open the print dialog. Try another browser.");
          finish();
        }
      })
      .catch(failed);
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", finish);
    };
  }, [job]);

  if (!pages.length && !job) return null;
  return (
    <>
      <button
        type="button"
        className={wholeSet ? "outline printSet" : "textBtn"}
        disabled={!!job}
        aria-busy={!!job}
        onClick={() => {
          setError("");
          setJob(pages);
        }}
      >
        <Printer aria-hidden="true" />
        {job ? "Preparing…" : wholeSet ? "Print all sheets" : "Print sheets"}
      </button>
      {error && (
        <span role="alert" className="printError">
          {error}
        </span>
      )}
      {job &&
        createPortal(
          <div className="printSheets" aria-hidden="true" ref={stack}>
            {job.map((id, index) => (
              <img key={index} alt="" src={"/api/sheet/" + id} loading="eager" />
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
