// Bundle and run each test file. jsdom stays external: it can't be bundled.
import { execFileSync } from "node:child_process";
import esbuild from "esbuild";

for (const name of ["lists", "reading"]) {
	const outfile = `node_modules/.cache/decimator-${name}-test.cjs`;
	await esbuild.build({
		entryPoints: [`test/${name}.test.ts`],
		bundle: true,
		platform: "node",
		external: ["jsdom"],
		outfile,
		logLevel: "warning",
	});
	execFileSync("node", [outfile], { stdio: "inherit" });
}
