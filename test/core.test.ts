import { test } from "node:test";
import assert from "node:assert/strict";
import {
	formatTime, parseTime, timestampLink, recordingPath, Stopwatch, planChunks, encodeWav, bytesToBase64, mergeSegments, paragraphs,
	transcriptMarkdown, summaryMarkdown, insertSummary, transcriptText, transcriptPathFor, extensionForMime, parseProtocolParams,
} from "../src/core";

test("formatTime and parseTime round trip", () => {
	assert.equal(formatTime(0), "00:00");
	assert.equal(formatTime(75.9), "01:15");
	assert.equal(formatTime(3725), "1:02:05");
	assert.equal(parseTime("1:02:05"), 3725);
	assert.equal(parseTime("02:05"), 125);
	assert.equal(parseTime("125"), 125);
	assert.equal(parseTime("2m5s"), 125);
	assert.equal(parseTime("1h"), 3600);
	assert.equal(parseTime("02:75"), null);
	assert.equal(parseTime("soon"), null);
	assert.equal(parseTime(""), null);
});

test("timestamp links are clickable obsidian:// links that encode the path", () => {
	const l = timestampLink("My Vault", "Recordings/Team sync #3.webm", 75);
	assert.equal(l, "[01:15](obsidian://tapescript?vault=My%20Vault&file=Recordings%2FTeam%20sync%20%233.webm&t=75)");
	const q = new URLSearchParams(l.slice(l.indexOf("?") + 1, -1));
	assert.deepEqual(parseProtocolParams(Object.fromEntries(q)), { file: "Recordings/Team sync #3.webm", t: 75 });
	assert.equal(parseProtocolParams({ t: "3" }), null);
});

test("recording paths and mime types", () => {
	const d = new Date(2026, 11, 2, 9, 5, 7);
	assert.equal(recordingPath("Recordings/", d, "webm"), "Recordings/Recording 2026-12-02 090507.webm");
	assert.equal(recordingPath("", d, "m4a"), "Recording 2026-12-02 090507.m4a");
	assert.equal(extensionForMime("audio/webm;codecs=opus"), "webm");
	assert.equal(extensionForMime("audio/mp4"), "m4a");
	assert.equal(transcriptPathFor("Recordings/Call.webm", ""), "Recordings/Call transcript.md");
	assert.equal(transcriptPathFor("Call.m4a", "Transcripts/"), "Transcripts/Call transcript.md");
});

test("stopwatch ignores paused time", () => {
	const w = new Stopwatch();
	w.start(1000);
	w.pause(6000); // 5 s
	assert.equal(w.elapsed(20000), 5);
	w.start(30000);
	assert.equal(w.elapsed(32500), 7.5);
});

test("planChunks cuts long audio at quiet points near the target length", () => {
	const rate = 1000;
	const s = new Float32Array(rate * 300).map((_, i) => Math.sin(i / 3) * 0.5);
	// silence at 112 s and 228 s
	s.fill(0, 112 * rate, 112 * rate + 400);
	s.fill(0, 228 * rate, 228 * rate + 400);
	const plan = planChunks(s, rate, 120, 15);
	assert.equal(plan.length, 3);
	assert.equal(plan[0][0], 0);
	assert.ok(Math.abs(plan[0][1] / rate - 112.2) < 0.3, String(plan[0][1]));
	assert.ok(Math.abs(plan[1][1] / rate - 228.2) < 0.3, String(plan[1][1]));
	assert.equal(plan[2][1], s.length);
	for (let i = 1; i < plan.length; i++) assert.equal(plan[i][0], plan[i - 1][1]);
	assert.deepEqual(planChunks(new Float32Array(rate * 100), rate), [[0, rate * 100]]);
});

test("encodeWav writes a valid 16-bit mono header", () => {
	const w = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000);
	assert.equal(w.length, 44 + 8);
	assert.equal(String.fromCharCode(...w.slice(0, 4)), "RIFF");
	const v = new DataView(w.buffer);
	assert.equal(v.getUint32(24, true), 16000);
	assert.equal(v.getInt16(46, true), 32767);
	assert.equal(v.getInt16(48, true), -32768);
	assert.equal(bytesToBase64(new Uint8Array([104, 105])), "aGk=");
});

test("segments are shifted by chunk offset, edge repeats removed, joined into paragraphs", () => {
	const m = mergeSegments([
		{ offset: 0, segments: [{ start: 0, end: 4, text: " Hello team." }, { start: 118, end: 120, text: "Next item." }] },
		{ offset: 119, segments: [{ start: 0, end: 2, text: "Next item." }, { start: 2, end: 6, text: "Budget is fine." }] },
	]);
	assert.deepEqual(m.map((x) => [x.start, x.text]), [[0, "Hello team."], [118, "Next item."], [121, "Budget is fine."]]);
	const p = paragraphs(m, 45, 420);
	assert.equal(p.length, 2);
	assert.equal(p[1].text, "Next item. Budget is fine.");
});

test("transcript note, summary insert and re-summarize", () => {
	const md = transcriptMarkdown("V", "Rec/a.webm", [{ start: 3, end: 5, text: "We ship Friday." }], "en");
	assert.ok(md.includes('audio: "[[Rec/a.webm]]"'));
	assert.ok(md.includes("[00:03](obsidian://tapescript?vault=V&file=Rec%2Fa.webm&t=3) We ship Friday."));
	assert.equal(transcriptText(md), "We ship Friday.");
	const block = summaryMarkdown({ points: ["Launch moves."], decisions: ["Ship Friday"], actions: [{ task: "Update pricing", owner: "Sarah" }, { task: "Book room" }] });
	assert.ok(block.includes("- [ ] Update pricing (Sarah)"));
	assert.ok(block.includes("- [ ] Book room\n"));
	const once = insertSummary(md, block);
	assert.ok(once.indexOf("## Summary") < once.indexOf("## Transcript"));
	assert.equal(transcriptText(once), "We ship Friday.");
	const twice = insertSummary(once, summaryMarkdown({ points: ["Second take."], decisions: [], actions: [] }));
	assert.equal(twice.match(/## Summary/g)!.length, 1);
	assert.ok(twice.includes("Second take.") && !twice.includes("Launch moves."));
	assert.ok(!twice.includes("## Decisions"));
	assert.equal(insertSummary("plain note", "## Summary\n\n- x\n"), "## Summary\n\n- x\n\nplain note");
});
