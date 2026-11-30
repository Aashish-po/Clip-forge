import { apiFetch } from "./api";

export interface Campaign {
  key: string;
  source: "contentrewards" | "own";
  id: string;
  title: string;
  brand: string;
  category: string;
  about: string;
  brief: string;
  rate: number;
  pool: boolean;
  budget: number;
  spent: number;
  left: number;
  creators: number;
  platforms: string[];
  verified: boolean;
  apply: boolean;
  launched: number;
  thumb: string;
  logo: string;
  url: string;
  mine: boolean;
  ready: boolean;
  hashtags: string[];
  color: number;
  imported_id: string;
  pay?: { platform: string; rate: number; min_payout: number; max_payout: number }[];
}

export interface CampaignList {
  campaigns: Campaign[];
  source: string;
  own: number;
  public: boolean;
}

export function getCampaigns(signal?: AbortSignal) {
  return apiFetch<CampaignList>("/api/campaigns", { signal });
}

export function getCampaign(key: string, signal?: AbortSignal) {
  return apiFetch<Campaign>(`/api/campaigns/${encodeURIComponent(key)}`, { signal });
}

export function saveCampaign(data: Partial<Campaign> & { name?: string; imported_id?: string }, key?: string) {
  return apiFetch<Campaign>(
    key ? `/api/campaigns/${encodeURIComponent(key)}` : "/api/campaigns",
    {
      method: key ? "PUT" : "POST",
      body: JSON.stringify(data),
    },
  );
}

export function deleteCampaign(key: string) {
  return apiFetch<{ ok: boolean }>(`/api/campaigns/${encodeURIComponent(key)}`, {
    method: "DELETE",
  });
}

export function applyCampaign(key: string, creatorId: string) {
  return apiFetch<{ campaign: Campaign; creator: { id: string } }>(
    `/api/campaigns/${encodeURIComponent(key)}/use`,
    {
      method: "POST",
      body: JSON.stringify({ creator_id: creatorId }),
    },
  );
}

export async function uploadCampaignLogo(key: string, file: File) {
  const form = new FormData();
  form.set("file", file);
  return apiFetch<Campaign>(`/api/campaigns/${encodeURIComponent(key)}/logo`, {
    method: "POST",
    body: form,
  });
}
