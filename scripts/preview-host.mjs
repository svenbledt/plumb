// The commands around a hosted preview: host puts the last release online on the user's Cloudflare account, unhost
// takes all of it off again.
import { setTimeout as sleep } from "node:timers/promises";

import { CloudError, deleteWorker, deployWorker, listWorkers, needCf, pickAccount, workerCode } from "./preview-cloud.mjs";
import { addressIsGone, callHosted, forgetHosting, HostingError, hostLinks, newHosting, pullComments, readHosting, releaseFiles, uploadRelease, writeHosting } from "./preview-hosting.mjs";
import { lastRelease } from "./preview-server.mjs";
import { folderKey } from "./preview-store.mjs";

const DAY_MS = 24 * 3600e3;
// A new address takes a while to be known everywhere, and a deleted one to be forgotten.
const SETTLE_MS = 90_000;

// The record, and whether it was made in another folder, which counts only when the user has said the project moved.
function ownRecord(plumbDir, moved) {
  const found = readHosting(plumbDir);
  if (found === null) return { record: null, foreign: false };
  if (found.foreign && !moved) {
    throw new HostingError(
      "foreign",
      "the record of the hosted preview was made in another folder; if this project was moved here, run it again with --moved." +
        " A copy leaves the page to the project it came from",
    );
  }
  return { record: { ...found.record, folder: folderKey(plumbDir) }, foreign: found.foreign };
}

const onAccount = async (cf, { name, account }) => (await listWorkers(cf, account)).includes(name);

async function settle(attempt) {
  for (const end = Date.now() + SETTLE_MS; ; await sleep(2000)) {
    try {
      return await attempt();
    } catch (error) {
      if (!["gone", "offline"].includes(error.code) || Date.now() > end) throw error;
    }
  }
}

// What the page says of itself, or null when nothing of Plumb's is at its address.
async function look(record) {
  try {
    return await callHosted(record, "GET", "state");
  } catch (error) {
    if (error.code === "gone") return null;
    throw error;
  }
}

export async function host(projectDir, plumbDir, { days, account, moved }) {
  const own = ownRecord(plumbDir, moved);
  let { record } = own;
  const number = lastRelease(plumbDir);
  if (number === 0) throw new HostingError("no-release", "nothing is released yet; run release first");
  releaseFiles(plumbDir, number);
  // A record can come along with a project. Its address gets the design and its key only when the page is the user's.
  if (own.foreign && record.address !== null) {
    const cf = needCf(projectDir);
    await pickAccount(cf, record.account);
    if (!(await onAccount(cf, record))) {
      throw new HostingError("not-theirs", "the page in the record is not on this Cloudflare account; run unhost --moved to drop the record, then host again");
    }
  }
  const { files, key } = workerCode();
  let state = record?.address ? await look(record) : null;
  if (state === null || record.code !== key) {
    const cf = needCf(projectDir);
    const chosen = await pickAccount(cf, record?.account ?? account);
    // Written before anything is online, so that a setup that breaks off can still be removed.
    record = { ...(record ?? newHosting(plumbDir, { days })), account: chosen };
    writeHosting(plumbDir, record);
    record = { ...record, address: await deployWorker(cf, { ...record, files }), code: key };
    writeHosting(plumbDir, record);
    state = await settle(() => callHosted(record, "GET", "state"));
  }
  // Nothing is there, so nothing counts as deleted there: otherwise the next fetch would delete the comments here.
  if (state.phase === "empty") record.known = [];
  writeHosting(plumbDir, record);
  const ends = Date.now() + days * DAY_MS;
  await callHosted(record, "POST", "end", { ends });
  record.ends = ends;
  writeHosting(plumbDir, record);
  await uploadRelease(record, plumbDir, number);
  return record;
}

async function bringHome(cf, record, plumbDir) {
  try {
    await callHosted(record, "POST", "close", {});
    await pullComments(record, plumbDir);
  } catch (error) {
    if (error.code !== "gone") throw new HostingError(error.code, `nothing was deleted, as the comments could not be fetched: ${error.message}`);
    // Deleted in the dashboard, for one: there is nothing left to bring. Otherwise its comments are still in it.
    if (await onAccount(cf, record)) {
      throw new HostingError("gone", "nothing was deleted: the page does not answer at its address but is still on the account, maybe with new comments; run host to give it a working address, then unhost");
    }
  }
}

export async function unhost(projectDir, plumbDir, { moved }) {
  const { record, foreign } = ownRecord(plumbDir, moved);
  if (record === null) return;
  if (record.account === null) return forgetHosting(plumbDir);
  const cf = needCf(projectDir);
  await pickAccount(cf, record.account);
  if (foreign && !(await onAccount(cf, record))) return forgetHosting(plumbDir);
  if (record.address !== null) {
    if (foreign) writeHosting(plumbDir, record);
    await bringHome(cf, record, plumbDir);
  }
  await deleteWorker(cf, record);
  if (record.address !== null) {
    for (const end = Date.now() + SETTLE_MS; !(await addressIsGone(record)); await sleep(2000)) {
      if (Date.now() > end) {
        throw new HostingError("still-there", "the page is deleted at Cloudflare, but its address could not be seen to be gone; run unhost again in some minutes");
      }
    }
  }
  forgetHosting(plumbDir);
}

// For a page whose record was lost. Its comments cannot be fetched, as their key was in that record.
export async function findHosted(projectDir, { account }) {
  const cf = needCf(projectDir);
  return listWorkers(cf, await pickAccount(cf, account));
}

export async function deleteByName(projectDir, { name, account }) {
  const cf = needCf(projectDir);
  const chosen = await pickAccount(cf, account);
  if (!(await listWorkers(cf, chosen)).includes(name)) throw new CloudError("the account has no hosted preview of that name");
  await deleteWorker(cf, { name, account: chosen });
}

// What is hosted, as lines for the user, or none.
export async function hostedLines(plumbDir) {
  const found = readHosting(plumbDir);
  if (found === null) return [];
  const { record, foreign } = found;
  if (record.address === null) return ["hosted: unfinished"];
  let state = "moved";
  if (!foreign) {
    try {
      state = (await callHosted(record, "GET", "state")).phase === "live" ? "live" : "ended";
    } catch (error) {
      state = error.code === "gone" ? "gone" : "unreachable";
    }
  }
  const links = hostLinks(record);
  return [`hosted: ${state}`, `host: ${links.host}`, `reviewers: ${links.reviewers}`, `hosted until: ${new Date(record.ends).toISOString()}`];
}
