import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { parseDocument } from "yaml";

const workflowsDir = new URL("../.github/workflows/", import.meta.url).pathname;

// These actions gained a Node.js 24 runtime in their next major version.
// Using the Node.js 20 majors makes GitHub Actions emit a deprecation warning
// and force the action onto the Node.js 24 runtime.
const node24Actions = new Map([
	["actions/checkout", 5],
	["actions/setup-node", 5],
	["pnpm/action-setup", 5],
]);

function actionReferences() {
	const references = [];
	for (const file of readdirSync(workflowsDir)) {
		if (!file.endsWith(".yml") && !file.endsWith(".yaml")) continue;
		const source = readFileSync(join(workflowsDir, file), "utf8");
		for (const line of source.split("\n")) {
			const match = line.match(/^\s*(?:-\s*)?uses:\s*([^\s#]+)(?:\s+#\s*(\S+))?/);
			if (match) references.push({ file, uses: match[1], version: match[2] ?? "" });
		}
	}
	return references;
}

test("workflows pin actions to a full commit SHA and name the release", () => {
	const references = actionReferences();
	assert.ok(references.length > 0, "no action references found");
	for (const { file, uses, version } of references) {
		assert.match(uses, /^[^@]+@[0-9a-f]{40}$/, `${file} uses ${uses}; expected a full commit SHA`);
		assert.match(version, /^v\d+\.\d+\.\d+$/, `${file} uses ${uses} without a "# vX.Y.Z" comment`);
	}
});

test("workflows use Node.js 24 action releases", () => {
	for (const { file, uses, version } of actionReferences()) {
		const [action] = uses.split("@");
		const minimum = node24Actions.get(action);
		if (minimum === undefined) continue;
		const major = Number.parseInt(version.replace(/^v/, ""), 10);
		assert.ok(
			Number.isInteger(major) && major >= minimum,
			`${file} uses ${uses} (${version}); expected ${action}@v${minimum} or newer for Node.js 24`,
		);
	}
});

test("publish workflow uses npm trusted publishing on a GitHub-hosted runner", () => {
	const source = readFileSync(join(workflowsDir, "publish.yml"), "utf8");
	const runners = [...source.matchAll(/^\s*runs-on:\s*(\S+)/gm)].map((m) => m[1]);
	assert.ok(runners.length > 0, "publish.yml declares no runner");
	for (const runner of runners) {
		assert.match(
			runner,
			/^ubuntu-(?:latest|\d{2}\.\d{2})$/,
			`publish.yml runs on ${runner}; npm trusted publishing requires a GitHub-hosted runner`,
		);
	}
	assert.match(source, /id-token:\s*write/);
	assert.match(source, /GITHUB_REF_NAME, "v" \+ pkg\.version/);
	assert.doesNotMatch(source, /NODE_AUTH_TOKEN|NPM_TOKEN|secrets\./);
});

test("workflow files are valid YAML", () => {
	const files = readdirSync(workflowsDir).filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"));
	assert.ok(files.length > 0, "no workflow files found");
	for (const file of files) {
		const document = parseDocument(readFileSync(join(workflowsDir, file), "utf8"));
		assert.deepEqual(
			document.errors.map((error) => error.message),
			[],
			`${file} is not valid YAML`,
		);
	}
});
