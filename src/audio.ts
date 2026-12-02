import { downmix, encodeWav, planChunks, bytesToBase64 } from "./core";

export const RATE = 16000;

export interface PreparedChunk {
	offset: number; // seconds from the start of the file
	seconds: number;
	base64: string;
}

/** Decode any audio the app can play, resample to 16 kHz mono and split into ~2 minute WAV chunks. */
export async function prepareChunks(data: ArrayBuffer): Promise<{ duration: number; chunks: PreparedChunk[] }> {
	const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
	const ctx = new Ctx({ sampleRate: RATE });
	let buf: AudioBuffer;
	try {
		buf = await ctx.decodeAudioData(data);
	} finally {
		void ctx.close();
	}
	const channels: Float32Array[] = [];
	for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
	let mono = downmix(channels);
	if (buf.sampleRate !== RATE) mono = await resample(mono, buf.sampleRate);
	const plan = planChunks(mono, RATE, 120, 15);
	const chunks = plan.map(([a, b]) => ({
		offset: a / RATE,
		seconds: (b - a) / RATE,
		base64: bytesToBase64(encodeWav(mono.subarray(a, b), RATE)),
	}));
	return { duration: mono.length / RATE, chunks };
}

async function resample(samples: Float32Array, from: number): Promise<Float32Array> {
	const off = new OfflineAudioContext(1, Math.ceil((samples.length * RATE) / from), RATE);
	const b = off.createBuffer(1, samples.length, from);
	b.getChannelData(0).set(samples);
	const src = off.createBufferSource();
	src.buffer = b;
	src.connect(off.destination);
	src.start();
	const out = await off.startRendering();
	return out.getChannelData(0);
}
