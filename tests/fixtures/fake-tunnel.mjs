// Stands in for cloudflared in the tests: no network, only the output the server reads.
// --fail exits 1 with nothing said; --silent says nothing and waits; --stubborn ignores SIGTERM.
const args = process.argv.slice(2);

if (args.includes("--fail")) process.exit(1);
if (args.includes("--stubborn")) process.on("SIGTERM", () => {});
if (!args.includes("--silent")) {
  process.stderr.write(`args: ${JSON.stringify(args)}\n`);
  setTimeout(() => process.stderr.write("INF |  https://quiet-river-fake.trycloudflare.com  |\n"), 100);
}
// Waits to be stopped, but never outlives a test run that forgot it.
setTimeout(() => process.exit(2), 60_000);
