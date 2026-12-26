// Loaded before a command under test: sends what is meant for Cloudflare to the stand-in on this machine, never out.
const real = globalThis.fetch;
globalThis.fetch = (address, init) => {
  const { hostname, pathname, search } = new URL(address);
  if (hostname === "127.0.0.1") return real(address, init);
  if (!process.env.PLUMB_TEST_HOSTED) throw new Error(`a test wanted to reach ${hostname}`);
  return real(`${process.env.PLUMB_TEST_HOSTED}${pathname}${search}`, init);
};
