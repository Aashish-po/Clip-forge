import { apiFetch } from "./api";
import type { ClipLook } from "./look";

export interface StyleTemplate {
  id: string;
  name: string;
  look: ClipLook["look"];
}

export interface TemplatePayload {
  templates: StyleTemplate[];
  default: string;
  fonts: Record<string, string>;
  em: Record<string, number>;
  hk: Record<string, number>;
  anims: string[];
  layouts: Record<string, string>;
  hq: boolean;
}

export function getTemplates(signal?: AbortSignal): Promise<TemplatePayload> {
  return apiFetch<TemplatePayload>("/api/templates", { signal });
}

export function createTemplate(name: string, look: ClipLook["look"]): Promise<TemplatePayload> {
  return apiFetch<TemplatePayload>("/api/templates", {
    method: "POST",
    body: JSON.stringify({ name, look }),
  });
}

export function editTemplate(id: string, name: string, look: ClipLook["look"]): Promise<TemplatePayload> {
  return apiFetch<TemplatePayload>(`/api/templates/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify({ name, look }),
  });
}

export function deleteTemplate(id: string): Promise<TemplatePayload> {
  return apiFetch<TemplatePayload>(`/api/templates/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function setDefaultTemplate(id: string): Promise<TemplatePayload> {
  return apiFetch<TemplatePayload>(`/api/templates/${encodeURIComponent(id)}/default`, { method: "POST" });
}
