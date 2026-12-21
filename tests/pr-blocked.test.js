import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedDetail, ghBlockCauses, parseGhBlockCauses, parseGhDetail, parseGhPr, parseGlabMr, prKey } from "../mods/argus-pull-requests/model.js";
import { BLOCK_CAUSES_BATCH, ghBlockCausesArgs } from "../mods/argus-pull-requests/forge.js";
import { blockWanted, prSignature, reviewText, withBlockCauses } from "../mods/argus-pull-requests/board.js";
import { verdictOf } from "../mods/argus-pull-requests/detail.js";

const repo = "example-org/example-repo";

function ghRaw(overrides = {}) {
  return {
    number: 7,
    title: "Example title",
    url: `https://github.com/${repo}/pull/7`,
    author: { login: "octo-user" },
    headRefName: "feature/seven",
    baseRefName: "main",
    isDraft: false,
    state: "OPEN",
    reviewDecision: "APPROVED",
    latestReviews: [{ author: { login: "octo-reviewer" }, state: "APPROVED" }],
    statusCheckRollup: [],
    mergeable: "MERGEABLE",
    mergeStateStatus: "BLOCKED",
    updatedAt: "2026-01-02T00:00:00Z",
    ...overrides,
  };
}

function glNode(overrides = {}) {
  return {
    iid: "9",
    title: "Example title",
    webUrl: "https://gitlab.example.com/example-group/example-project/-/merge_requests/9",
    draft: false,
    state: "opened",
    sourceBranch: "feature/nine",
    targetBranch: "main",
    updatedAt: "2026-01-02T00:00:00Z",
    author: { username: "octo-user" },
    approvedBy: { nodes: [{ username: "octo-reviewer" }] },
    conflicts: false,
    detailedMergeStatus: "DISCUSSIONS_NOT_RESOLVED",
    headPipeline: null,
    targetProject: { fullPath: "example-group/example-project" },
    ...overrides,
  };
}

const threads = (...resolved) => ({ nodes: resolved.map((isResolved) => ({ isResolved })) });
const rollup = (...contexts) => ({ nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: contexts } } } }] });
const run = (name, conclusion, isRequired = false) => ({ __typename: "CheckRun", name, conclusion, isRequired });

// Parsing

test("parseGhPr: a blocked pull request's causes are not known yet; behind the base is known", () => {
  assert.equal(parseGhPr(ghRaw(), repo).blockedBy, null);
  assert.deepEqual(parseGhPr(ghRaw({ mergeStateStatus: "BEHIND" }), repo).blockedBy, ["behind base branch"]);
  assert.equal(parseGhPr(ghRaw({ mergeStateStatus: "CLEAN" }), repo).blockedBy, null);
});

test("parseGlabMr: a blocked merge request names its cause from the merge status", () => {
  assert.deepEqual(parseGlabMr(glNode(), "gitlab.example.com").blockedBy, ["unresolved threads"]);
  assert.deepEqual(parseGlabMr(glNode({ detailedMergeStatus: "CI_MUST_PASS" }), "gitlab.example.com").blockedBy, ["pipeline must pass"]);
  assert.deepEqual(parseGlabMr(glNode({ detailedMergeStatus: "SOME_NEW_STATUS" }), "gitlab.example.com").blockedBy, ["some new status"]);
  assert.equal(parseGlabMr(glNode({ detailedMergeStatus: "MERGEABLE" }), "gitlab.example.com").blockedBy, null);
});

test("ghBlockCauses: unresolved threads count only when the base requires resolved conversations", () => {
  const pull = { reviewThreads: threads(true, false, false), baseRef: { branchProtectionRule: { requiresConversationResolution: true, requiredStatusCheckContexts: [] }, rules: { nodes: [] } } };
  assert.deepEqual(ghBlockCauses(pull), ["2 unresolved threads"]);
  const one = { ...pull, reviewThreads: threads(false) };
  assert.deepEqual(ghBlockCauses(one), ["1 unresolved thread"]);
  const notRequired = { ...pull, baseRef: { branchProtectionRule: { requiresConversationResolution: false }, rules: { nodes: [] } } };
  assert.deepEqual(ghBlockCauses(notRequired), []);
  // Without admin rights GitHub gives no branch protection rule; a ruleset can still require it.
  const ruleset = { ...pull, baseRef: { branchProtectionRule: null, rules: { nodes: [{ type: "PULL_REQUEST", parameters: { requiredReviewThreadResolution: true } }] } } };
  assert.deepEqual(ghBlockCauses(ruleset), ["2 unresolved threads"]);
});

test("ghBlockCauses: required checks that did not pass, reported or still missing", () => {
  const pull = {
    reviewThreads: threads(),
    baseRef: { branchProtectionRule: { requiredStatusCheckContexts: ["build", "deploy-preview"] }, rules: { nodes: [{ type: "REQUIRED_STATUS_CHECKS", parameters: { requiredStatusChecks: [{ context: "lint" }] } }] } },
    commits: rollup(run("build", "SUCCESS"), run("lint", null), run("optional", "FAILURE"), run("security", null, true), { __typename: "StatusContext", context: "ci/legacy", state: "SUCCESS", isRequired: true }),
  };
  // deploy-preview has not reported, lint and security still run.
  assert.deepEqual(ghBlockCauses(pull), ["3 required checks not passed"]);
  const passed = { ...pull, baseRef: { branchProtectionRule: null, rules: { nodes: [] } }, commits: rollup(run("skipped", "SKIPPED", true), run("neutral", "NEUTRAL", true)) };
  assert.deepEqual(ghBlockCauses(passed), []);
});

test("ghBlockCauses: a pull request with nothing known has no cause", () => {
  assert.deepEqual(ghBlockCauses({}), []);
  assert.deepEqual(ghBlockCauses(null), []);
});

test("ghBlockCausesArgs reads every pull request in one query, every value a variable", () => {
  const prs = [{ repo, number: 7 }, { repo: "example-org/other-repo", number: 12 }];
  const args = ghBlockCausesArgs(prs);
  assert.deepEqual(args.slice(0, 2), ["api", "graphql"]);
  const query = args[3];
  assert.match(query, /^query=query\(\$o0: String!, \$n0: String!, \$k0: Int!, \$o1: String!, \$n1: String!, \$k1: Int!\)/);
  assert.match(query, /p1: repository\(owner: \$o1, name: \$n1\) \{ pullRequest\(number: \$k1\)/);
  assert.match(query, /isRequired\(pullRequestNumber: \$k0\)/);
  assert.match(query, /requiresConversationResolution/);
  assert.ok(args.includes("o1=example-org") && args.includes("n1=other-repo") && args.includes("k1=12"));
  assert.ok(BLOCK_CAUSES_BATCH > 0 && BLOCK_CAUSES_BATCH <= 50);
});

test("parseGhBlockCauses keys the causes by pull request and keeps partial data", () => {
  const prs = [parseGhPr(ghRaw({ number: 1 }), repo), parseGhPr(ghRaw({ number: 2 }), repo)];
  const pull = { reviewThreads: threads(false), baseRef: { branchProtectionRule: { requiresConversationResolution: true }, rules: { nodes: [] } } };
  const text = JSON.stringify({ data: { p0: { pullRequest: pull }, p1: null }, errors: [{ message: "Could not resolve" }] });
  assert.deepEqual(parseGhBlockCauses(text, prs), { [prKey(prs[0])]: ["1 unresolved thread"] });
  assert.throws(() => parseGhBlockCauses(JSON.stringify({ errors: [{ message: "Bad credentials" }] }), prs), /Bad credentials/);
});

// Board

test("blockWanted lists the approved GitHub pull requests that are blocked with causes not known", () => {
  const approved = parseGhPr(ghRaw({ number: 1 }), repo);
  const behind = parseGhPr(ghRaw({ number: 2, mergeStateStatus: "BEHIND" }), repo);
  const required = parseGhPr(ghRaw({ number: 3, reviewDecision: "REVIEW_REQUIRED" }), repo);
  const clean = parseGhPr(ghRaw({ number: 4, mergeStateStatus: "CLEAN" }), repo);
  const gitLab = parseGlabMr(glNode(), "gitlab.example.com");
  assert.deepEqual(blockWanted([approved, behind, required, clean, gitLab]), [approved]);
});

test("withBlockCauses fills the read causes; an unread pull request stays unknown", () => {
  const a = parseGhPr(ghRaw({ number: 1 }), repo);
  const b = parseGhPr(ghRaw({ number: 2 }), repo);
  const [filledA, filledB] = withBlockCauses([a, b], { [prKey(a)]: ["1 unresolved thread"] });
  assert.deepEqual(filledA.blockedBy, ["1 unresolved thread"]);
  assert.equal(filledB.blockedBy, null);
});

test("reviewText: an approved pull request that cannot merge says why", () => {
  const pr = parseGhPr(ghRaw(), repo);
  assert.equal(reviewText(pr), "approved · blocked");
  assert.equal(reviewText({ ...pr, blockedBy: [] }), "approved · blocked");
  assert.equal(reviewText({ ...pr, blockedBy: ["1 unresolved thread", "1 required check not passed"] }), "approved · 1 unresolved thread, 1 required check not passed");
  assert.equal(reviewText(parseGhPr(ghRaw({ mergeStateStatus: "CLEAN" }), repo)), "approved");
  assert.equal(reviewText(parseGhPr(ghRaw({ reviewDecision: "REVIEW_REQUIRED" }), repo)), "review required");
  assert.equal(reviewText(parseGlabMr(glNode(), "gitlab.example.com")), "approved · unresolved threads");
  // A board kept from an older version has no blockedBy.
  const old = { ...pr };
  delete old.blockedBy;
  assert.equal(reviewText(old), "approved · blocked");
});

test("prSignature changes when the causes change", () => {
  const pr = parseGhPr(ghRaw(), repo);
  assert.notEqual(prSignature(pr), prSignature({ ...pr, blockedBy: ["1 unresolved thread"] }));
});

// Pane

test("blockedDetail: the pane names the causes the board read, else a generic reason", () => {
  const raw = ghRaw({ reviewRequests: [], reviews: [], comments: [], body: "", headRefOid: "abc" });
  const detail = parseGhDetail(JSON.stringify(raw), repo);
  assert.match(detail.merge.reason, /branch protection rule or ruleset/);
  const named = blockedDetail(detail, ["1 unresolved thread"]);
  assert.equal(named.merge.reason, "1 unresolved thread");
  assert.match(verdictOf(named).reasons, /1 unresolved thread/);
  assert.equal(blockedDetail(detail, null), detail);
  assert.equal(blockedDetail(detail, []), detail);
  // Behind the base keeps its own reason.
  const behind = parseGhDetail(JSON.stringify({ ...raw, mergeStateStatus: "BEHIND" }), repo);
  assert.equal(blockedDetail(behind, ["1 unresolved thread"]), behind);
});
