import { useCallback, useEffect, useState } from "react";
import { getTemplates, type TemplatePayload } from "./templates";

export function useTemplates() {
  const [payload, setPayload] = useState<TemplatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  const reload = useCallback(() => {
    setLoading(true);
    setError("");
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getTemplates(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setPayload(data);
          setError("");
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Could not load saved styles.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    if (!payload) return;
    let style = document.getElementById("clipgrid-template-fonts");
    if (!style) {
      style = document.createElement("style");
      style.id = "clipgrid-template-fonts";
      document.head.appendChild(style);
    }
    style.textContent = Object.entries(payload.fonts).map(([family, file]) =>
      '@font-face{font-family:' + JSON.stringify("pcf " + family) + ';src:url(' +
      JSON.stringify("/fonts/" + encodeURIComponent(file)) + ') format("truetype");font-display:swap}'
    ).join("");
  }, [payload]);

  return { payload, loading, error, reload, update: setPayload };
}
