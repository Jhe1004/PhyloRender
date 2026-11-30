import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { downloadArtifacts, parseDownloadArgs, versionedFilename } from "./phylorender_mcp_client.mjs";

function mockClient(payloads) {
  return {
    async readResource({ uri }) {
      const name = uri.split("/").pop();
      const entry = payloads[name];
      if (!entry) throw new Error(`Unexpected resource ${uri}`);
      return { contents: [entry] };
    },
  };
}

test("versionedFilename distinguishes distinct figure IDs cleanly", () => {
  const a = versionedFilename("figure.svg", 1, "11111111-2222-3333-4444-555555555555");
  const b = versionedFilename("figure.svg", 1, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  assert.notEqual(a, b);
  assert.match(a, /^fig_111111112222_v1\.svg$/);
  assert.equal(versionedFilename("report.json", 2, "11111111-2222-3333-4444-555555555555"), "fig_111111112222_v2_report.json");
  assert.equal(versionedFilename("figure.svg", 1), "figure_v1.svg");
});

test("downloadArtifacts allows idempotent repeat downloads and multiple figures in one folder without half-written errors", async () => {
  const outDir = await mkdtemp(path.join(os.tmpdir(), "phylorender-dl-"));
  const fid1 = "11111111-2222-3333-4444-555555555555";
  const fid2 = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  try {
    const client1 = mockClient({
      "figure.svg": { mimeType: "image/svg+xml", text: "<svg>1</svg>" },
      "figure.png": { mimeType: "image/png", blob: Buffer.from("png1").toString("base64") },
      "report.json": { mimeType: "application/json", text: "{\"ok\":1}" },
      "spec.json": { mimeType: "application/json", text: "{\"rev\":1}" },
    });
    const first = await downloadArtifacts({
      client: client1, base: `phylorender://figures/${fid1}/revisions/1`,
      artifactList: ["figure.svg", "report.json", "spec.json"],
      revision: 1, figureId: fid1, outputDirectory: outDir,
    });
    assert.ok(first.every(item => item.status === "written"));

    // Repeat same revision adding --png succeeds idempotently without EEXIST
    const second = await downloadArtifacts({
      client: client1, base: `phylorender://figures/${fid1}/revisions/1`,
      artifactList: ["figure.svg", "figure.png", "report.json", "spec.json"],
      revision: 1, figureId: fid1, outputDirectory: outDir,
    });
    assert.equal(second.find(item => item.artifact === "figure.png")?.status, "written");
    assert.equal(second.find(item => item.artifact === "figure.svg")?.status, "existing");

    // Different figure in the exact same directory writes cleanly without collisions
    const client2 = mockClient({
      "figure.svg": { mimeType: "image/svg+xml", text: "<svg>2</svg>" },
      "report.json": { mimeType: "application/json", text: "{\"ok\":2}" },
      "spec.json": { mimeType: "application/json", text: "{\"rev\":1}" },
    });
    const other = await downloadArtifacts({
      client: client2, base: `phylorender://figures/${fid2}/revisions/1`,
      artifactList: ["figure.svg", "report.json", "spec.json"],
      revision: 1, figureId: fid2, outputDirectory: outDir,
    });
    assert.ok(other.every(item => item.status === "written"));

    // Conflicting content fails before writing ANY partial file (e.g. panel-1.svg)
    const clientChanged = mockClient({
      "figure.svg": { mimeType: "image/svg+xml", text: "<svg>CHANGED</svg>" },
      "figure.png": { mimeType: "image/png", blob: Buffer.from("png1").toString("base64") },
      "panel-1.svg": { mimeType: "image/svg+xml", text: "<svg>panel1</svg>" },
      "report.json": { mimeType: "application/json", text: "{\"ok\":1}" },
      "spec.json": { mimeType: "application/json", text: "{\"rev\":1}" },
    });
    await assert.rejects(downloadArtifacts({
      client: clientChanged, base: `phylorender://figures/${fid1}/revisions/1`,
      artifactList: ["panel-1.svg", "figure.svg", "report.json", "spec.json"],
      revision: 1, figureId: fid1, outputDirectory: outDir,
    }), /No partial files were written/);
    const filesAfterFailure = await readdir(outDir);
    assert.equal(filesAfterFailure.some(name => name.includes("panel-1")), false);

    // Explicit --overwrite replaces cleanly
    const parsed = parseDownloadArgs([fid1, "1", outDir, "--overwrite", "--png"]);
    assert.equal(parsed.overwrite, true);
    const overwritten = await downloadArtifacts({
      client: clientChanged, base: `phylorender://figures/${fid1}/revisions/1`,
      artifactList: ["figure.svg", "report.json", "spec.json"],
      revision: 1, figureId: fid1, outputDirectory: outDir, overwrite: true,
    });
    assert.equal(overwritten.find(item => item.artifact === "figure.svg")?.status, "overwritten");
    assert.equal(await readFile(path.join(outDir, "fig_111111112222_v1.svg"), "utf8"), "<svg>CHANGED</svg>");
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});
