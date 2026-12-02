import { requestUrl } from "obsidian";
import type { Segment, SummaryResult } from "./core";

// E:LAB Pro: the same key as Vault Tidy Pro unlocks Pro in every E:LAB plugin.
export const API_BASE = "https://vault-tidy.elab-studio.com";
export const BUY_URL = "https://vault-tidy.elab-studio.com/#pricing";
export const PLUGIN_ID = "tapescript";

export class ProError extends Error {
	constructor(message: string, public status = 0, public limit?: string) {
		super(message);
	}
}

export interface ActivationResult {
	instanceId: string;
	email?: string;
	plan?: string;
}

export async function activateLicense(key: string, instanceName: string): Promise<ActivationResult> {
	const res = await requestUrl({
		url: API_BASE + "/v1/license/activate",
		method: "POST",
		contentType: "application/json",
		body: JSON.stringify({ key: key.trim(), instance_name: instanceName, plugin: PLUGIN_ID }),
		throw: false,
	});
	const j = (res.json ?? {}) as { instanceId?: string; email?: string; plan?: string; error?: string };
	if (res.status >= 400 || !j.instanceId) throw new ProError(j.error || `Activation failed (HTTP ${res.status})`, res.status);
	return { instanceId: j.instanceId, email: j.email, plan: j.plan };
}

export async function deactivateLicense(key: string, instanceId: string): Promise<void> {
	await requestUrl({
		url: API_BASE + "/v1/license/deactivate",
		method: "POST",
		contentType: "application/json",
		body: JSON.stringify({ key, instanceId }),
		throw: false,
	});
}

async function call<T>(key: string, instanceId: string, path: string, body: unknown): Promise<T> {
	const res = await requestUrl({
		url: API_BASE + path,
		method: "POST",
		contentType: "application/json",
		headers: { "X-License-Key": key, "X-Instance-Id": instanceId },
		body: JSON.stringify(body),
		throw: false,
	});
	let j: (T & { error?: string; limit?: string }) | null = null;
	try {
		j = res.json as T & { error?: string; limit?: string };
	} catch {
		j = null;
	}
	if (res.status >= 400 || !j) throw new ProError(j?.error || `Server error (HTTP ${res.status})`, res.status, j?.limit);
	return j;
}

export function transcribeChunk(key: string, instanceId: string, audioBase64: string, language: string) {
	return call<{ text: string; language: string | null; segments: Segment[]; remainingSeconds?: number }>(key, instanceId, "/v1/transcribe", {
		audio: audioBase64,
		language: language || undefined,
	});
}

export function summarizeText(key: string, instanceId: string, text: string) {
	return call<SummaryResult & { remaining?: number }>(key, instanceId, "/v1/summarize", { text });
}
