// Preloaded into every command the preview's tests start: a server notes its process id, so that one without a state
// file is found all the same.
if (process.argv.includes("--foreground")) require("node:fs").appendFileSync(process.env.PLUMB_TEST_SERVERS, `${process.pid}\n`);
