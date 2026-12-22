// Turns forge CLI output into the pull request model.

import { isObject, parseJson, unexpected, glReply, glNodes, webUrl } from "./forge-cli.js";

/** @typedef {import("./remote.js").Provider} Provider */
/** @typedef {{passed: number, failed: number, running: number, total: number}} Checks */
/** @typedef {{provider: Provider, host: string, repo: string, number: number, title: string, url: string, author: string, headRef: string, baseRef: string, isDraft: boolean, state: "open"|"closed"|"merged", reviewDecision: "approved"|"changes_requested"|"review_required"|null, checks: Checks, mergeable: "mergeable"|"conflicting"|"blocked"|"unknown", updatedAt: string, localPath: string|null, changesRequestedBy: string[], approvedBy?: string[], botApprovers?: string[]|null, blockedBy?: string[]|null}} Pr */
/** `changesRequestedBy` holds the reviewers whose latest review requests changes. It is empty when the read gives no reviews. */
/** `approvedBy` holds the reviewers whose latest review approves. `botApprovers` holds the bots among them, null while not known. `blockedBy` holds short causes that stop a blocked merge, null while not known. */
/** @typedef {{name: string, state: "passed"|"failed"|"running", url: string|null}} Check */
/** `url` is the page of the check run or job, when the forge gives one. */
/** @typedef {{name: string, state: "approved"|"changes_requested"|"commented"|"dismissed"|"pending"|"requested", bot?: boolean, ignored?: boolean}} Reviewer */
/** `bot` marks a bot account. `ignored` marks a bot approval that the board does not count. */
/**
 * @typedef {{author: string, body: string, at: string, kind: "comment"|"review", state: "approved"|"changes_requested"|"commented"|"dismissed"|null, id: string|null}} Entry
 *   `state` and `id` belong to reviews; `id` is the GitHub review id, null on GitLab.
 * @typedef {{author: string, body: string, at: string}} ThreadComment
 * @typedef {{path: string, line: number|null, resolved: boolean, reviewId: string|null, comments: ThreadComment[]}} Thread
 *   A file comment thread; `reviewId` links it to its GitHub review, null on GitLab.
 */
/** @typedef {{pr: Pr, body: string, headSha: string|null, squash: boolean, checks: Check[], reviewers: Reviewer[], merge: {state: Pr["mergeable"], reason: string|null}, conversation: Entry[], threads: Thread[], threadsError: string|null, threadsNote: string|null, squashLocked: boolean, names: Record<string, string>}} Detail */
/** `names` maps a login to the display name the forge gives, for the logins that have one. */

const GH_HOST = "github.com";

const GH_PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const GH_FAILED = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "STALE"]);
const GH_CONTEXT_FAILED = new Set(["ERROR", "FAILURE"]);

// Forge values are looked up here, so the map has no prototype: "constructor" finds nothing.
const GH_REVIEW_STATES = Object.assign(Object.create(null), {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
  COMMENTED: "commented",
  DISMISSED: "dismissed",
  PENDING: "pending",
});

// Forge values are looked up here, so the map has no prototype: "constructor" finds nothing.
const GH_MERGE_REASONS = Object.assign(Object.create(null), {
  BEHIND: "The head branch is behind the base branch.",
  BLOCKED: "Blocked by a branch protection rule or ruleset.",
  DIRTY: "There are merge conflicts.",
  UNSTABLE: "Mergeable, but some checks are not passing.",
  UNKNOWN: "GitHub is still checking.",
});

/**
 * @param {{host: string, repo: string, number: number}} pr
 * @returns {string}
 */
export function prKey(pr) {
  return `${pr.host}/${pr.repo}#${pr.number}`.toLowerCase();
}

/**
 * Reads a GitHub pull request URL or a GitLab merge request URL.
 * @param {string} url
 * @returns {?{host: string, repo: string, number: number}}
 */
export function parsePrUrl(url) {
  if (typeof url !== "string") return null;
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  const gitlab = /^\/(.+?)\/-\/merge_requests\/(\d+)\/?$/.exec(parsed.pathname);
  const github = /^\/([^/]+\/[^/]+)\/pull\/(\d+)\/?$/.exec(parsed.pathname);
  const match = gitlab ?? github;
  if (!match) return null;
  return { host: parsed.host.toLowerCase(), repo: match[1], number: Number(match[2]) };
}

/**
 * @param {string} text `gh search prs --json number,url` output.
 * @returns {Array<{host: string, repo: string, number: number}>}
 */
export function parseGhSearch(text) {
  const raw = parseJson(text, "gh");
  if (!Array.isArray(raw)) throw unexpected("gh");
  const found = [];
  for (const item of raw) {
    const ref = isObject(item) ? parsePrUrl(item.url) : null;
    if (ref) found.push(ref);
  }
  return found;
}

/**
 * @param {unknown} rollup `statusCheckRollup` from gh.
 * @returns {Check[]}
 */
export function ghCheckList(rollup) {
  if (!Array.isArray(rollup)) return [];
  const checks = [];
  for (const entry of rollup) {
    if (!isObject(entry)) continue;
    const name = String(entry.name ?? entry.context ?? "");
    // A check run links its run page; a status context links its target.
    const url = webUrl(entry.detailsUrl) ?? webUrl(entry.targetUrl);
    if (typeof entry.status === "string" || typeof entry.conclusion === "string") {
      if (entry.status !== "COMPLETED") checks.push({ name, state: "running", url });
      else if (GH_PASSED.has(entry.conclusion)) checks.push({ name, state: "passed", url });
      else if (GH_FAILED.has(entry.conclusion)) checks.push({ name, state: "failed", url });
      else checks.push({ name, state: "running", url });
    } else if (typeof entry.state === "string") {
      if (entry.state === "SUCCESS") checks.push({ name, state: "passed", url });
      else if (GH_CONTEXT_FAILED.has(entry.state)) checks.push({ name, state: "failed", url });
      else checks.push({ name, state: "running", url });
    }
  }
  return checks;
}

/**
 * Sets an own key on a names map. A plain assignment of "__proto__" would change the prototype.
 * @param {Record<string, string>} names
 * @param {string} login
 * @param {string} name
 */
function setName(names, login, name) {
  Object.defineProperty(names, login, { value: name, enumerable: true, writable: true, configurable: true });
}

/**
 * The page of a GitLab path, or null when the path is not one. The origin is the one of the
 * merge request's own web URL when that is an http(s) URL, else `https://<host>`.
 * @param {string} host
 * @param {unknown} path A path such as `/group/project/-/jobs/8`.
 * @param {unknown} [mrUrl] The merge request's web URL.
 * @returns {string|null}
 */
function glPageUrl(host, path, mrUrl) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//") || /\s/.test(path)) return null;
  const origin = typeof mrUrl === "string" ? /^(https?:\/\/[^/\s]+)/.exec(mrUrl)?.[1] : undefined;
  return `${origin ?? `https://${host}`}${path}`;
}

/**
 * @param {Check[]} checks
 * @returns {Checks}
 */
export function summarize(checks) {
  const sums = { passed: 0, failed: 0, running: 0, total: checks.length };
  for (const check of checks) sums[check.state] += 1;
  return sums;
}

function ghMergeable(raw) {
  const status = raw.mergeStateStatus;
  if (raw.mergeable === "CONFLICTING" || status === "DIRTY") return "conflicting";
  if (raw.mergeable === "MERGEABLE" && ["CLEAN", "HAS_HOOKS", "UNSTABLE"].includes(status)) return "mergeable";
  if (status === "BLOCKED" || status === "BEHIND") return "blocked";
  return "unknown";
}

function ghState(state) {
  if (state === "OPEN") return "open";
  if (state === "MERGED") return "merged";
  return "closed";
}

function ghDecision(decision) {
  switch (decision) {
    case "APPROVED":
      return "approved";
    case "CHANGES_REQUESTED":
      return "changes_requested";
    case "REVIEW_REQUIRED":
      return "review_required";
    default:
      return null;
  }
}

/**
 * The logins whose latest review has `wanted` state. The first review of each login counts, as in `ghReviewers`.
 * @param {unknown} latestReviews `latestReviews` from gh.
 * @param {string} wanted
 * @returns {string[]}
 */
function ghLatestWith(latestReviews, wanted) {
  const seen = new Set();
  const names = [];
  for (const review of Array.isArray(latestReviews) ? latestReviews : []) {
    const name = review?.author?.login;
    const state = GH_REVIEW_STATES[review?.state];
    if (typeof name !== "string" || !state || seen.has(name)) continue;
    seen.add(name);
    if (state === wanted) names.push(name);
  }
  return names;
}

/**
 * @param {object} raw One `gh pr list|view --json` object.
 * @param {string} repo
 * @returns {Pr}
 */
export function parseGhPr(raw, repo) {
  if (!isObject(raw) || typeof raw.number !== "number") throw unexpected("gh");
  return {
    provider: "github",
    host: GH_HOST,
    repo,
    number: raw.number,
    title: String(raw.title ?? ""),
    url: String(raw.url ?? ""),
    author: String(raw.author?.login ?? ""),
    headRef: String(raw.headRefName ?? ""),
    baseRef: String(raw.baseRefName ?? ""),
    isDraft: raw.isDraft === true,
    state: ghState(raw.state),
    reviewDecision: ghDecision(raw.reviewDecision),
    checks: summarize(ghCheckList(raw.statusCheckRollup)),
    mergeable: ghMergeable(raw),
    updatedAt: String(raw.updatedAt ?? ""),
    localPath: null,
    changesRequestedBy: ghLatestWith(raw.latestReviews, "changes_requested"),
    // gh gives no account type, so the bots come from a GraphQL read (`parseGhReviewAuthors`, `parseGhThreads`).
    approvedBy: ghLatestWith(raw.latestReviews, "approved"),
    botApprovers: null,
    // gh gives no cause for BLOCKED, so it comes from a GraphQL read (`parseGhBlockCauses`).
    blockedBy: raw.mergeStateStatus === "BEHIND" ? ["behind base branch"] : null,
  };
}

/**
 * @param {string} text `gh pr list --json` output.
 * @param {string} repo
 * @returns {Pr[]}
 */
export function parseGhList(text, repo) {
  const raw = parseJson(text, "gh");
  if (!Array.isArray(raw)) throw unexpected("gh");
  return raw.map((item) => parseGhPr(item, repo));
}

function ghReviewers(raw) {
  const reviewers = [];
  const seen = new Set();
  for (const review of Array.isArray(raw.latestReviews) ? raw.latestReviews : []) {
    const name = review?.author?.login;
    const state = GH_REVIEW_STATES[review?.state];
    if (typeof name !== "string" || !state || seen.has(name)) continue;
    seen.add(name);
    reviewers.push({ name, state });
  }
  for (const request of Array.isArray(raw.reviewRequests) ? raw.reviewRequests : []) {
    const name = request?.login ?? request?.slug ?? request?.name;
    if (typeof name !== "string" || seen.has(name)) continue;
    seen.add(name);
    reviewers.push({ name, state: "requested" });
  }
  return reviewers;
}

function ghConversation(raw) {
  const entries = [];
  for (const comment of Array.isArray(raw.comments) ? raw.comments : []) {
    const body = String(comment?.body ?? "");
    if (body === "") continue;
    entries.push({ author: String(comment?.author?.login ?? ""), body, at: String(comment?.createdAt ?? ""), kind: "comment", state: null, id: null });
  }
  // Every submitted review is an entry, also without a body (most approvals), so its file threads have a place.
  for (const review of Array.isArray(raw.reviews) ? raw.reviews : []) {
    const state = GH_REVIEW_STATES[review?.state];
    if (!state || state === "pending") continue;
    const id = typeof review?.id === "string" && review.id !== "" ? review.id : null;
    entries.push({ author: String(review?.author?.login ?? ""), body: String(review?.body ?? ""), at: String(review?.submittedAt ?? ""), kind: "review", state, id });
  }
  return entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/**
 * The review threads from `gh api graphql` output for `GH_THREADS_QUERY`. Comments are sorted
 * by time; a thread belongs to the review of its first comment. `truncated` is true when the
 * list reached its limit of 100.
 * @param {string} text
 * `names` maps each participant's login to their display name, when they set one.
 * @returns {{threads: Thread[], truncated: boolean, names: Record<string, string>}}
 */
export function parseGhThreads(text) {
  const raw = parseJson(text, "gh");
  if (!isObject(raw)) throw unexpected("gh");
  if (Array.isArray(raw.errors) && raw.errors.length > 0) throw new Error(String(raw.errors[0]?.message ?? "unexpected gh output"));
  const nodes = raw.data?.repository?.pullRequest?.reviewThreads?.nodes;
  if (!Array.isArray(nodes)) throw unexpected("gh");
  const threads = [];
  for (const node of nodes) {
    if (!isObject(node) || typeof node.path !== "string") continue;
    const comments = (Array.isArray(node.comments?.nodes) ? node.comments.nodes : [])
      .filter(isObject)
      .map((comment) => ({ author: String(comment.author?.login ?? ""), body: String(comment.body ?? ""), at: String(comment.createdAt ?? ""), review: comment.pullRequestReview?.id }))
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const line = Number.isInteger(node.line) ? node.line : Number.isInteger(node.originalLine) ? node.originalLine : null;
    const first = comments[0]?.review;
    threads.push({
      path: node.path,
      line,
      resolved: node.isResolved === true,
      reviewId: typeof first === "string" && first !== "" ? first : null,
      comments: comments.map(({ author, body, at }) => ({ author, body, at })),
    });
  }
  /** @type {Record<string, string>} */
  const names = {};
  // Participants, and requested reviewers who have not taken part yet.
  const pull = raw.data?.repository?.pullRequest;
  const requested = Array.isArray(pull?.reviewRequests?.nodes) ? pull.reviewRequests.nodes.map((request) => request?.requestedReviewer) : [];
  const people = [...(Array.isArray(pull?.participants?.nodes) ? pull.participants.nodes : []), ...requested];
  for (const person of people) {
    const name = typeof person?.name === "string" ? person.name.trim() : "";
    if (typeof person?.login === "string" && name !== "") setName(names, person.login, name);
  }
  return { threads, truncated: nodes.length >= THREAD_LIMIT, names, bots: ghBots(pull?.latestReviews) };
}

/**
 * The logins of the bot accounts in a GraphQL `latestReviews` connection, optionally only those whose review has `state`.
 * @param {unknown} connection
 * @param {string} [state] A GitHub review state, such as "APPROVED".
 * @returns {string[]}
 */
function ghBots(connection, state) {
  const nodes = Array.isArray(connection?.nodes) ? connection.nodes : [];
  const bots = [];
  for (const node of nodes) {
    const login = node?.author?.login;
    if (node?.author?.__typename !== "Bot" || typeof login !== "string" || bots.includes(login)) continue;
    if (state === undefined || node.state === state) bots.push(login);
  }
  return bots;
}

/**
 * The bots whose latest review approves, per pull request, from `gh api graphql` output for
 * `ghReviewAuthorsArgs(prs)`. A pull request the reply does not hold stays out. Errors fail the
 * read only when the reply has no data.
 * @param {string} text
 * @param {Pr[]} prs The pull requests in the order the query names them.
 * @returns {Record<string, string[]>} Keyed by `prKey`.
 */
export function parseGhReviewAuthors(text, prs) {
  const raw = parseJson(text, "gh");
  if (!isObject(raw)) throw unexpected("gh");
  if (!isObject(raw.data)) {
    if (Array.isArray(raw.errors) && raw.errors.length > 0) throw new Error(String(raw.errors[0]?.message ?? "unexpected gh output"));
    throw unexpected("gh");
  }
  /** @type {Record<string, string[]>} */
  const found = {};
  prs.forEach((pr, index) => {
    const pull = raw.data[`p${index}`]?.pullRequest;
    if (isObject(pull)) found[prKey(pr)] = ghBots(pull.latestReviews, "APPROVED");
  });
  return found;
}

const PASSED_CONCLUSIONS = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

/**
 * The causes that block the merge of a GitHub pull request, from a `ghBlockCausesArgs` node:
 * unresolved threads when the base requires resolved conversations, and required checks that did
 * not pass or did not report. A branch protection rule the viewer cannot read counts as none.
 * @param {unknown} pull
 * @returns {string[]}
 */
export function ghBlockCauses(pull) {
  if (!isObject(pull)) return [];
  const base = isObject(pull.baseRef) ? pull.baseRef : {};
  const protection = isObject(base.branchProtectionRule) ? base.branchProtectionRule : {};
  const rules = (Array.isArray(base.rules?.nodes) ? base.rules.nodes : []).filter(isObject);
  const causes = [];

  const resolution = protection.requiresConversationResolution === true || rules.some((rule) => rule.type === "PULL_REQUEST" && rule.parameters?.requiredReviewThreadResolution === true);
  const threads = Array.isArray(pull.reviewThreads?.nodes) ? pull.reviewThreads.nodes : [];
  const unresolved = threads.filter((thread) => isObject(thread) && thread.isResolved === false).length;
  if (resolution && unresolved > 0) causes.push(unresolved === 1 ? "1 unresolved thread" : `${unresolved} unresolved threads`);

  const required = new Set(Array.isArray(protection.requiredStatusCheckContexts) ? protection.requiredStatusCheckContexts.filter((name) => typeof name === "string") : []);
  for (const rule of rules) {
    if (rule.type !== "REQUIRED_STATUS_CHECKS" || !Array.isArray(rule.parameters?.requiredStatusChecks)) continue;
    for (const check of rule.parameters.requiredStatusChecks) if (typeof check?.context === "string") required.add(check.context);
  }
  const passed = new Set();
  const contexts = pull.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes;
  for (const context of Array.isArray(contexts) ? contexts : []) {
    if (!isObject(context)) continue;
    const name = context.__typename === "StatusContext" ? context.context : context.name;
    if (typeof name !== "string") continue;
    if (context.isRequired === true) required.add(name);
    const ok = context.__typename === "StatusContext" ? context.state === "SUCCESS" : PASSED_CONCLUSIONS.has(context.conclusion);
    if (ok) passed.add(name);
  }
  const waiting = [...required].filter((name) => !passed.has(name)).length;
  if (waiting > 0) causes.push(waiting === 1 ? "1 required check not passed" : `${waiting} required checks not passed`);
  return causes;
}

/**
 * The causes that block each pull request, from `gh api graphql` output for
 * `ghBlockCausesArgs(prs)`. A pull request the reply does not hold stays out. Errors fail the read
 * only when the reply has no data.
 * @param {string} text
 * @param {Pr[]} prs The pull requests in the order the query names them.
 * @returns {Record<string, string[]>} Keyed by `prKey`.
 */
export function parseGhBlockCauses(text, prs) {
  const raw = parseJson(text, "gh");
  if (!isObject(raw)) throw unexpected("gh");
  if (!isObject(raw.data)) {
    if (Array.isArray(raw.errors) && raw.errors.length > 0) throw new Error(String(raw.errors[0]?.message ?? "unexpected gh output"));
    throw unexpected("gh");
  }
  /** @type {Record<string, string[]>} */
  const found = {};
  prs.forEach((pr, index) => {
    const pull = raw.data[`p${index}`]?.pullRequest;
    if (isObject(pull)) found[prKey(pr)] = ghBlockCauses(pull);
  });
  return found;
}

/**
 * The detail with the causes that the board read for a blocked pull request as its merge reason.
 * Behind the base keeps its own reason, and no causes leave the detail as it is.
 * @param {Detail} detail
 * @param {string[]|null|undefined} causes
 * @returns {Detail}
 */
export function blockedDetail(detail, causes) {
  if (!Array.isArray(causes) || causes.length === 0) return detail;
  if (detail.merge.state !== "blocked" || Array.isArray(detail.pr.blockedBy)) return detail;
  return { ...detail, merge: { ...detail.merge, reason: causes.join(", ") } };
}

/**
 * The detail with the result of the thread read: its threads and limit note, or the read's error.
 * A failed thread read leaves the rest of the detail as it is.
 * @param {Detail} detail
 * @param {{threads: Thread[], truncated: boolean, names?: Record<string, string>, bots?: string[]}|null} read
 * @param {string|null} error
 * @returns {Detail}
 */
export function mergeThreads(detail, read, error) {
  if (read === null) return { ...detail, threads: [], threadsNote: null, threadsError: error };
  const merged = { ...detail, threads: read.threads, threadsNote: read.truncated ? THREADS_LIMIT_NOTE : null, threadsError: null, names: { ...detail.names, ...(read.names ?? {}) } };
  return markBots(merged, read.bots ?? null);
}

/**
 * The detail with `bots` known: each bot reviewer marked, and the bots among the approvers. Null leaves it as it is.
 * @param {Detail} detail
 * @param {string[]|null} bots
 * @returns {Detail}
 */
export function markBots(detail, bots) {
  if (bots === null) return detail;
  const known = new Set(bots);
  const approvedBy = detail.pr.approvedBy ?? [];
  return {
    ...detail,
    pr: { ...detail.pr, botApprovers: approvedBy.filter((name) => known.has(name)) },
    reviewers: detail.reviewers.map((reviewer) => (known.has(reviewer.name) ? { ...reviewer, bot: true } : reviewer)),
  };
}

/**
 * @param {string} text `gh pr view --json` output.
 * @param {string} repo
 * @returns {Detail}
 */
export function parseGhDetail(text, repo) {
  const raw = parseJson(text, "gh");
  if (!isObject(raw)) throw unexpected("gh");
  const pr = parseGhPr(raw, repo);
  const names = {};
  const authorName = typeof raw.author?.name === "string" ? raw.author.name.trim() : "";
  if (pr.author !== "" && authorName !== "") setName(names, pr.author, authorName);
  return {
    pr,
    body: String(raw.body ?? ""),
    headSha: shaOf(raw.headRefOid),
    squash: false,
    checks: ghCheckList(raw.statusCheckRollup),
    reviewers: ghReviewers(raw),
    merge: { state: pr.mergeable, reason: GH_MERGE_REASONS[raw.mergeStateStatus] ?? null },
    conversation: ghConversation(raw),
    threads: [],
    threadsError: null,
    threadsNote: null,
    squashLocked: false,
    names,
  };
}

const GL_PASSED = new Set(["SUCCESS", "SKIPPED"]);
const GL_FAILED = new Set(["FAILED", "CANCELED"]);
const GL_UNKNOWN_MERGE = new Set(["CHECKING", "UNCHECKED", "PREPARING", "APPROVALS_SYNCING"]);

// Forge values are looked up here, so the map has no prototype: "constructor" finds nothing.
const GL_REVIEW_STATES = Object.assign(Object.create(null), {
  APPROVED: "approved",
  REQUESTED_CHANGES: "changes_requested",
  REVIEWED: "commented",
  REVIEW_STARTED: "pending",
  UNAPPROVED: "dismissed",
  UNREVIEWED: "requested",
});

// Forge values are looked up here, so the map has no prototype: "constructor" finds nothing.
const GL_MERGE_REASONS = Object.assign(Object.create(null), {
  UNCHECKED: "Merge status has not been checked.",
  CHECKING: "Currently checking for mergeability.",
  COMMITS_STATUS: "Source branch exists and contains commits.",
  CI_MUST_PASS: "Pipeline must succeed before merging.",
  CI_STILL_RUNNING: "Pipeline is still running.",
  DISCUSSIONS_NOT_RESOLVED: "Discussions must be resolved before merging.",
  DRAFT_STATUS: "Merge request must not be draft before merging.",
  NOT_OPEN: "Merge request must be open before merging.",
  NOT_APPROVED: "Merge request must be approved before merging.",
  BLOCKED_STATUS: "Merge request dependencies must be merged.",
  EXTERNAL_STATUS_CHECKS: "Status checks must pass.",
  PREPARING: "Merge request diff is being created.",
  JIRA_ASSOCIATION: "Either the title or description must reference a Jira issue.",
  CONFLICT: "There are conflicts between the source and target branches.",
  NEED_REBASE: "Merge request needs to be rebased.",
  APPROVALS_SYNCING: "Merge request approvals currently syncing.",
  LOCKED_PATHS: "Merge request includes locked paths.",
  LOCKED_LFS_FILES: "Merge request includes locked LFS files.",
  MERGE_TIME: "Merge request may not be merged outside the specified time frame.",
  SECURITY_POLICIES_VIOLATIONS: "All policy rules must be satisfied.",
  TITLE_NOT_MATCHING: "Merge request title does not match required regex.",
  REQUESTED_CHANGES: "Indicates a reviewer has requested changes.",
  SECURITY_POLICY_PIPELINE_CHECK: "All security policy pipelines must succeed.",
});

function upper(value) {
  return typeof value === "string" ? value.toUpperCase() : "";
}

function lookup(table, key) {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/** The merge requests of a list connection; one without a usable iid is left out. */
function glMergeRequests(connection, host) {
  return glNodes(connection)
    .filter((node) => isObject(node) && glIid(node) !== null)
    .map((node) => parseGlabMr(node, host));
}

function glPipelineState(status) {
  const value = upper(status);
  if (GL_PASSED.has(value)) return "passed";
  if (GL_FAILED.has(value)) return "failed";
  return "running";
}

function glChecks(node, host) {
  return isObject(node.headPipeline) ? [{ name: "pipeline", state: glPipelineState(node.headPipeline.status), url: glPageUrl(host, node.headPipeline.path, node.webUrl) }] : [];
}

function glDecision(node) {
  const status = upper(node.detailedMergeStatus);
  if (status === "REQUESTED_CHANGES") return "changes_requested";
  if (status === "NOT_APPROVED") return "review_required";
  const approvers = node.approvedBy?.nodes;
  return Array.isArray(approvers) && approvers.length > 0 ? "approved" : null;
}

function glMergeable(node) {
  const status = upper(node.detailedMergeStatus);
  if (node.conflicts === true || status === "CONFLICT") return "conflicting";
  if (status === "MERGEABLE") return "mergeable";
  if (status === "" || GL_UNKNOWN_MERGE.has(status)) return "unknown";
  return "blocked";
}

function glState(state) {
  const value = upper(state);
  if (value === "OPENED") return "open";
  if (value === "MERGED") return "merged";
  return "closed";
}

// Forge values are looked up here, so the map has no prototype: "constructor" finds nothing.
const GL_BLOCK_CAUSES = Object.assign(Object.create(null), {
  BLOCKED_STATUS: "dependencies not merged",
  CI_MUST_PASS: "pipeline must pass",
  CI_STILL_RUNNING: "pipeline running",
  DISCUSSIONS_NOT_RESOLVED: "unresolved threads",
  EXTERNAL_STATUS_CHECKS: "status checks must pass",
  JIRA_ASSOCIATION: "needs a Jira reference",
  LOCKED_LFS_FILES: "locked LFS files",
  LOCKED_PATHS: "locked paths",
  MERGE_TIME: "outside the merge window",
  NEED_REBASE: "needs rebase",
  SECURITY_POLICIES_VIOLATIONS: "policy rules not met",
  SECURITY_POLICY_PIPELINE_CHECK: "security pipelines must pass",
  TITLE_NOT_MATCHING: "title does not match the rule",
});

/**
 * The short cause of a blocked merge request, from its merge status. Null when it is not blocked.
 * @param {object} node
 * @returns {string[]|null}
 */
function glBlockedBy(node) {
  if (glMergeable(node) !== "blocked") return null;
  const status = upper(node.detailedMergeStatus);
  return [lookup(GL_BLOCK_CAUSES, status) ?? status.toLowerCase().replaceAll("_", " ")];
}

function glReason(status) {
  const value = upper(status);
  if (value === "" || value === "MERGEABLE") return null;
  return lookup(GL_MERGE_REASONS, value) ?? String(status).toLowerCase().replaceAll("_", " ");
}

/**
 * The merge request number of `node`: a positive whole number, as a number or a string of digits.
 * @param {object} node
 * @returns {?number}
 */
function glIid(node) {
  const iid = node.iid;
  const text = typeof iid === "number" ? String(iid) : typeof iid === "string" ? iid : "";
  if (!/^\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

/**
 * @param {object} node One merge request from the GitLab GraphQL API.
 * @param {string} host
 * @returns {Pr}
 */
export function parseGlabMr(node, host) {
  const number = isObject(node) ? glIid(node) : null;
  if (number === null) throw unexpected("glab");
  return {
    provider: "gitlab",
    host,
    repo: String(node.targetProject?.fullPath ?? ""),
    number,
    title: String(node.title ?? ""),
    url: String(node.webUrl ?? ""),
    author: String(node.author?.username ?? ""),
    headRef: String(node.sourceBranch ?? ""),
    baseRef: String(node.targetBranch ?? ""),
    isDraft: node.draft === true,
    state: glState(node.state),
    reviewDecision: glDecision(node),
    checks: summarize(glChecks(node, host)),
    mergeable: glMergeable(node),
    updatedAt: String(node.updatedAt ?? ""),
    localPath: null,
    changesRequestedBy: glReviewers(node)
      .filter((reviewer) => reviewer.state === "changes_requested")
      .map((reviewer) => reviewer.name),
    approvedBy: glApprovers(node).map((approver) => approver.username),
    botApprovers: glApprovers(node)
      .filter((approver) => approver.bot === true)
      .map((approver) => approver.username),
    blockedBy: glBlockedBy(node),
  };
}

/** The approvers of a merge request that have a username. */
function glApprovers(node) {
  const nodes = node.approvedBy?.nodes;
  return Array.isArray(nodes) ? nodes.filter((approver) => isObject(approver) && typeof approver.username === "string") : [];
}

/**
 * @param {string} text `glab api graphql` output for the current user query.
 * @param {string} host
 * @returns {{needsReview: Pr[], mine: Pr[]}}
 */
export function parseGlabUser(text, host) {
  const data = glReply(text);
  if (data.currentUser === null) throw new Error("not signed in");
  if (!isObject(data.currentUser)) throw unexpected("glab");
  const user = data.currentUser;
  return {
    needsReview: glMergeRequests(user.reviewRequestedMergeRequests, host),
    mine: glMergeRequests(user.authoredMergeRequests, host),
  };
}

/**
 * @param {string} text `glab api graphql` output for the project query.
 * @param {string} host
 * @returns {Pr[]}
 */
export function parseGlabProject(text, host) {
  const data = glReply(text);
  if (data.project === null) throw new Error("project not found");
  if (!isObject(data.project)) throw unexpected("glab");
  return glMergeRequests(data.project.mergeRequests, host);
}

function glJobChecks(node, host) {
  if (!isObject(node.headPipeline)) return [];
  const jobs = node.headPipeline.jobs?.nodes;
  if (!Array.isArray(jobs) || jobs.length === 0) return glChecks(node, host);
  return jobs.filter(isObject).map((job) => ({ name: String(job.name ?? ""), state: glPipelineState(job.status), url: glPageUrl(host, job.webPath, node.webUrl) }));
}

function glReviewers(node) {
  const nodes = node.reviewers?.nodes;
  if (!Array.isArray(nodes)) return [];
  const reviewers = [];
  for (const reviewer of nodes) {
    if (!isObject(reviewer) || typeof reviewer.username !== "string") continue;
    const state = lookup(GL_REVIEW_STATES, upper(reviewer.mergeRequestInteraction?.reviewState)) ?? "requested";
    reviewers.push(reviewer.bot === true ? { name: reviewer.username, state, bot: true } : { name: reviewer.username, state });
  }
  return reviewers;
}

/** The text that says a GitHub thread list stopped at its limit. */
export const THREADS_LIMIT_NOTE = "Showing the first 100 file comment threads.";

/** The text that says a GitLab discussion list stopped at its limit. The limit counts every discussion. */
export const DISCUSSIONS_LIMIT_NOTE = "Showing the first 100 discussions.";

/** The most threads one read returns. */
const THREAD_LIMIT = 100;

/**
 * The human notes of a GitLab discussion, oldest first, without system notes.
 * @returns {Array<{author: string, name: string, body: string, at: string, position: unknown}>}
 */
function glNotes(discussion) {
  const nodes = discussion?.notes?.nodes;
  if (!Array.isArray(nodes)) return [];
  return nodes
    .filter((note) => isObject(note) && note.system !== true && String(note.body ?? "") !== "")
    .map((note) => ({ author: String(note.author?.username ?? ""), name: typeof note.author?.name === "string" ? note.author.name.trim() : "", body: String(note.body), at: String(note.createdAt ?? ""), position: note.position }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/**
 * The conversation and the file threads of a GitLab merge request. A discussion whose
 * first note has a file position is a thread; the notes of every other discussion are entries.
 * `names` maps each note author's username to their display name.
 * @returns {{conversation: Entry[], threads: Thread[], threadsNote: string|null, names: Record<string, string>}}
 */
function glDiscussions(node) {
  const nodes = node.discussions?.nodes;
  if (!Array.isArray(nodes)) return { conversation: [], threads: [], threadsNote: null, names: {} };
  const conversation = [];
  const threads = [];
  /** @type {Record<string, string>} */
  const names = {};
  for (const discussion of nodes) {
    if (!isObject(discussion)) continue;
    const notes = glNotes(discussion);
    if (notes.length === 0) continue;
    for (const note of notes) if (note.author !== "" && note.name !== "") setName(names, note.author, note.name);
    const position = notes[0].position;
    if (isObject(position) && typeof position.filePath === "string") {
      const line = Number.isInteger(position.newLine) ? position.newLine : Number.isInteger(position.oldLine) ? position.oldLine : null;
      threads.push({
        path: position.filePath,
        line,
        resolved: discussion.resolved === true,
        reviewId: null,
        comments: notes.map(({ author, body, at }) => ({ author, body, at })),
      });
      continue;
    }
    for (const { author, body, at } of notes) conversation.push({ author, body, at, kind: "comment", state: null, id: null });
  }
  conversation.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return { conversation, threads, threadsNote: nodes.length >= THREAD_LIMIT ? DISCUSSIONS_LIMIT_NOTE : null, names };
}

/**
 * The discussions' names plus the names of the author and the reviewers, so a person who has not commented shows by name too.
 * @param {{names: Record<string, string>}} discussions
 * @param {object} node The merge request.
 */
function withPeopleNames(discussions, node) {
  const names = { ...discussions.names };
  for (const person of [node.author, ...(Array.isArray(node.reviewers?.nodes) ? node.reviewers.nodes : [])]) {
    const name = typeof person?.name === "string" ? person.name.trim() : "";
    if (typeof person?.username === "string" && name !== "" && !Object.hasOwn(names, person.username)) setName(names, person.username, name);
  }
  return { ...discussions, names };
}

/**
 * @param {string} text `glab api graphql` output for the detail query.
 * @param {string} host
 * @returns {Detail}
 */
export function parseGlabDetail(text, host) {
  const data = glReply(text);
  if (data.project === null) throw new Error("project not found");
  if (!isObject(data.project)) throw unexpected("glab");
  if (data.project.mergeRequest === null) throw new Error("project not found");
  const node = data.project.mergeRequest;
  const pr = parseGlabMr(node, host);
  return {
    pr,
    body: String(node.description ?? ""),
    headSha: shaOf(node.diffHeadSha),
    squash: node.squashOnMerge === true,
    checks: glJobChecks(node, host),
    reviewers: glReviewers(node),
    merge: { state: pr.mergeable, reason: glReason(node.detailedMergeStatus) },
    ...withPeopleNames(glDiscussions(node), node),
    threadsError: null,
    squashLocked: node.targetProject?.squashReadOnly === true,
  };
}

/**
 * A commit SHA from a CLI reply, or null when it is missing or empty.
 * @param {unknown} value
 * @returns {string|null}
 */
function shaOf(value) {
  return typeof value === "string" && value !== "" ? value : null;
}

/** @typedef {{number: number, headSha: string, mergedAt: string|null, base: string|null}} Merged */

/**
 * A merged entry, or null when the number or the head commit is not valid. GitLab gives no merge
 * time for old merge requests, so `mergedAt` may be null. `base` is null when it is unknown.
 * @param {unknown} number
 * @param {unknown} headSha
 * @param {unknown} mergedAt
 * @param {unknown} base
 * @returns {Merged|null}
 */
function mergedEntry(number, headSha, mergedAt, base) {
  const value = typeof number === "string" ? Number(number) : number;
  if (!Number.isInteger(value) || value <= 0) return null;
  if (typeof headSha !== "string" || !/^[0-9a-f]{40}$/.test(headSha)) return null;
  return {
    number: value,
    headSha,
    mergedAt: typeof mergedAt === "string" && mergedAt !== "" ? mergedAt : null,
    base: typeof base === "string" && base !== "" ? base : null,
  };
}

/** Newest merge first; an entry with no merge time goes last. */
export function byMergedAt(a, b) {
  if (a.mergedAt === b.mergedAt) return 0;
  if (a.mergedAt === null) return 1;
  if (b.mergedAt === null) return -1;
  return a.mergedAt < b.mergedAt ? 1 : -1;
}

/**
 * `gh pr list --state merged --json number,headRefOid,mergedAt` output.
 * @param {string} text
 * @returns {Merged[]}
 */
export function parseGhMerged(text) {
  const raw = parseJson(text, "gh");
  if (!Array.isArray(raw)) throw unexpected("gh");
  return raw
    .filter((entry) => isObject(entry) && entry.isCrossRepository !== true)
    .map((entry) => mergedEntry(entry.number, entry.headRefOid, entry.mergedAt, entry.baseRefName))
    .filter((entry) => entry !== null)
    .sort(byMergedAt);
}

/**
 * `gh pr view --json number,state,headRefOid,mergedAt` output: the pull request when it is merged.
 * @param {string} text
 * @returns {Merged|null}
 */
export function parseGhPrState(text) {
  const raw = JSON.parse(text);
  if (!isObject(raw) || raw.state !== "MERGED") return null;
  return mergedEntry(raw.number, raw.headRefOid, raw.mergedAt, raw.baseRefName);
}

/** False for a merge request from another project (a fork). */
function sameProject(node) {
  return !(Number.isInteger(node.sourceProjectId) && Number.isInteger(node.targetProjectId) && node.sourceProjectId !== node.targetProjectId);
}

/**
 * `GL_MERGED_QUERY` output, without merge requests from other projects.
 * @param {string} text
 * @returns {Merged[]}
 */
export function parseGlMerged(text) {
  const nodes = glReply(text).project?.mergeRequests?.nodes;
  if (!Array.isArray(nodes)) return [];
  return nodes
    .filter((node) => isObject(node) && sameProject(node))
    .map((node) => mergedEntry(node.iid, node.diffHeadSha, node.mergedAt, node.targetBranch))
    .filter((entry) => entry !== null)
    .sort(byMergedAt);
}

/**
 * `GL_MR_STATE_QUERY` output: the merge request when it is merged.
 * @param {string} text
 * @returns {Merged|null}
 */
export function parseGlMrState(text) {
  const node = glReply(text).project?.mergeRequest;
  if (!isObject(node) || node.state !== "merged") return null;
  return mergedEntry(node.iid, node.diffHeadSha, node.mergedAt, node.targetBranch);
}

/** @typedef {{number: number, title: string, updatedAt: string}} Issue */

/**
 * The valid issues, newest update first. An issue needs a positive whole number and a title.
 * @param {Array<{number: unknown, title: unknown, updatedAt: unknown}>} items
 * @returns {Issue[]}
 */
function issueList(items) {
  const issues = [];
  for (const item of items) {
    if (!isObject(item) || !Number.isInteger(item.number) || item.number <= 0) continue;
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (title === "") continue;
    issues.push({ number: item.number, title, updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "" });
  }
  return issues.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

/**
 * `ghIssuesArgs` output.
 * @param {string} text
 * @returns {Issue[]}
 */
export function parseGhIssues(text) {
  const raw = parseJson(text, "gh");
  if (!Array.isArray(raw)) throw unexpected("gh");
  return issueList(raw);
}

/**
 * `GL_ISSUES_QUERY` output. GitLab gives `iid` as a string.
 * @param {string} text
 * @returns {Issue[]}
 */
export function parseGlIssues(text) {
  const data = glReply(text);
  if (data.project === null) throw new Error("project not found");
  const nodes = data.project?.issues?.nodes;
  if (!Array.isArray(nodes)) throw unexpected("glab");
  return issueList(nodes.map((node) => (isObject(node) && /^\d+$/.test(String(node.iid)) ? { ...node, number: Number(node.iid) } : null)));
}

/** @typedef {{number: number, branch: string, headSha: string, base: string|null}} MergedHead */

/**
 * A merged head, or null when the number, the branch or the head commit is not valid.
 * @returns {MergedHead|null}
 */
function mergedHead(number, branch, headSha, base) {
  const value = typeof number === "string" ? Number(number) : number;
  if (!Number.isInteger(value) || value <= 0) return null;
  if (typeof branch !== "string" || branch === "") return null;
  if (typeof headSha !== "string" || !/^[0-9a-f]{40}$/.test(headSha)) return null;
  return { number: value, branch, headSha, base: typeof base === "string" && base !== "" ? base : null };
}

/**
 * `ghMergedListArgs` output, without pull requests from forks.
 * @param {string} text
 * @returns {MergedHead[]}
 */
export function parseGhMergedList(text) {
  const raw = parseJson(text, "gh");
  if (!Array.isArray(raw)) throw unexpected("gh");
  return raw
    .filter((entry) => isObject(entry) && entry.isCrossRepository !== true)
    .map((entry) => mergedHead(entry.number, entry.headRefName, entry.headRefOid, entry.baseRefName))
    .filter((entry) => entry !== null);
}

/**
 * `GL_MERGED_LIST_QUERY` output, without merge requests from another project.
 * @param {string} text
 * @returns {MergedHead[]}
 */
export function parseGlMergedList(text) {
  const nodes = glReply(text).project?.mergeRequests?.nodes;
  if (!Array.isArray(nodes)) return [];
  return nodes
    .filter((node) => isObject(node) && sameProject(node))
    .map((node) => mergedHead(node.iid, node.sourceBranch, node.diffHeadSha, node.targetBranch))
    .filter((entry) => entry !== null);
}

/**
 * One entry of a project's merged list, for the Merged worktrees view. `merged` is null when the
 * head commit is not valid. `cross` is true for a pull request from a fork.
 * @typedef {{number: number, branch: string, cross: boolean, merged: Merged|null}} MergedListEntry
 * @typedef {{entries: MergedListEntry[], total: number}} MergedList
 * `total` is how many items the forge gave, so a caller can see a list that reached its limit.
 */

/**
 * `ghMergedListArgs` output with every entry, forks included.
 * @param {string} text
 * @returns {MergedList}
 */
export function parseGhMergedFull(text) {
  const raw = parseJson(text, "gh");
  if (!Array.isArray(raw)) throw unexpected("gh");
  const entries = [];
  for (const item of raw) {
    if (!isObject(item) || !Number.isInteger(item.number) || item.number <= 0) continue;
    entries.push({
      number: item.number,
      branch: typeof item.headRefName === "string" ? item.headRefName : "",
      cross: item.isCrossRepository === true,
      merged: mergedEntry(item.number, item.headRefOid, item.mergedAt, item.baseRefName),
    });
  }
  return { entries, total: raw.length };
}

/**
 * `GL_MERGED_LIST_QUERY` output with every entry, merge requests from other projects included.
 * @param {string} text
 * @returns {MergedList}
 */
export function parseGlMergedFull(text) {
  const nodes = glNodes(glReply(text).project?.mergeRequests);
  const entries = [];
  for (const node of nodes) {
    const number = isObject(node) ? glIid(node) : null;
    if (number === null) continue;
    entries.push({
      number,
      branch: typeof node.sourceBranch === "string" ? node.sourceBranch : "",
      cross: !sameProject(node),
      merged: mergedEntry(node.iid, node.diffHeadSha, node.mergedAt, node.targetBranch),
    });
  }
  return { entries, total: nodes.length };
}
